// Reads slide decks. A slide is a few loose boxes, not a column of prose, so it
// gets its own reader: repeated headers go, titles become chapters and headings,
// bullets become lists, formulas stay whole, and each slide is kept together.
const near = (a, b, d) => a.x0 - d < b.x1 && b.x0 - d < a.x1 && a.y0 - d < b.y1 && b.y0 - d < a.y1;
const join = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const box = l => l.reduce(join), mid = r => (r.y0 + r.y1) / 2;
const median = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0;
const key = t => t.toLowerCase().replace(/\d+/g, '#').replace(/[^\p{L}\p{N}#]+/gu, ' ').trim();
const LONE = /^[•◦▪●○■□◆➢➤▶►✓❖–—*·‣-]$/;
const MARK = /^\s*(?:([•◦▪●○■□◆➢➤▶►✓❖–—*·‣]|-(?![\d-]))\s*|(\(?\d{1,2}[.)]|[a-z][.)])\s+)(?=\S)/;
const MATH = /[\u0391-\u03C9√∑∏∫∂∇∞≤≥±−×÷≈≠∝]/;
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
    const row = rows.find(r => Math.abs(r.base - it.base) < Math.min(r.size, it.size) * 0.3 && it.size > r.size * 0.76);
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
      const l = st[k - 1], word = s.text.split(/\s/)[0].length * s.size * 0.5;
      const fresh = !cur || MARK.test(s.text) || s.cells && l.cells || l.x1 + word + s.size * 0.8 < right && !/^\p{Ll}/u.test(s.text);
      if (fresh) out.push(cur = { lines: [s] }); else cur.lines.push(s);
    });
  }
  for (const p of out) { Object.assign(p, box(p.lines), { base: p.lines[0].base, size: p.lines[0].size, tx: p.lines[0].x0 }); p.text = tidy(p.lines.map(l => l.text).join(' ')); p.items = p.lines.flatMap(l => l.items); }
  return out;
}
function runsOf(p, plainBold) {
  const runs = []; let prev = null;
  for (const l of p.lines) l.items.forEach((t, k) => {
    const i = !!t.st.i, b = !!t.st.b && !plainBold, sup = t.sup || 0, last = runs.at(-1); let sp = prev ? k ? !t.sup && t.x0 - prev.x1 > 0.13 * l.size ? ' ' : '' : ' ' : '';
    if (!k && last && /\p{Ll}-$/u.test(last.t) && /^\p{Ll}/u.test(t.str)) { last.t = last.t.slice(0, -1); sp = ''; }
    if (last && last.i === i && last.b === b && last.sup === sup) last.t += sp + t.str; else runs.push({ t: sp + t.str, i, b, sup }); prev = t;
  });
  for (const r of runs) r.t = tidy(r.t);
  return runs;
}

// Formulas: loose symbols close together, found by their characters and fonts.
function formulas(items) {
  const seed = new Set(items.filter(t => MATH.test(t.str) && (longWords(t.str) < 2 || t.str.length < 24 && /^\S{1,3}\s*=/.test(t.str)))); if (!seed.size) return [];
  const fonts = new Map(); for (const t of items) { const f = fonts.get(t.fn) || [0, 0]; f[0]++; f[1] += t.str.length < 4; fonts.set(t.fn, f); }
  const mathy = t => { const f = fonts.get(t.fn); return f[1] / f[0] > 0.5; }, loose = t => !LONE.test(t.str) && (t.str.length < 4 && longWords(t.str) < 1 || mathy(t) && t.str.length < 24 && longWords(t.str) < 3);
  let groups = [...seed].map(t => [t]);
  const pool = new Set(items.filter(t => !seed.has(t) && loose(t))); let grew = true;
  while (grew) {
    grew = false;
    for (const g of groups) { const b = box(g), d = Math.min(30, Math.max(...g.map(t => Math.min(t.size, 48))) * 0.45); for (const t of pool) if (near(b, t, d)) { g.push(t); pool.delete(t); grew = true; } }
    for (let i = 0; i < groups.length; i++) for (let j = groups.length - 1; j > i; j--) { const a = box(groups[i]), b = box(groups[j]), s = Math.min(48, groups[i][0].size), row = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0; if (near(a, b, s * 0.5) || row && near(a, b, s * 3.2) && !items.some(t => !seed.has(t) && !groups[i].includes(t) && !groups[j].includes(t) && near(join(a, b), t, -2))) { groups[i].push(...groups.splice(j, 1)[0]); grew = true; } }
  }
  return groups.filter(g => g.reduce((n, t) => n + t.str.length, 0) > 2);
}

export class Deck {
  constructor(src) { this.src = src; this.head = new Set(); this.top = new Map(); this.sections = new Set(); this.decor = new Set(); this.path = []; this.section = ''; this.title = ''; this.boldAll = false; }

  // Goes through the words of the whole deck once, to learn what repeats.
  async learn(first) {
    const { src } = this, N = Math.min(src.numPages, 150), all = new Map(), lead = new Map(), after = new Map(), rects = new Map(), pages = []; let bold = 0, chars = 0;
    for (let n = 1; n <= N; n++) pages.push(first[n] || await src.words(n));
    const segs = pages.map(p => segments(p.items));
    segs.forEach((l, i) => { for (const k of new Set(l.filter(s => s.y1 < pages[i].h * 0.25 || s.y0 > pages[i].h * 0.88).map(s => key(s.text) + '@' + Math.round(s.y0 / pages[i].h * 12)))) all.set(k, (all.get(k) || 0) + 1); });
    for (const [k, c] of all) if (k[0] !== '@' && c >= Math.max(3, N * (/@(1[01]|12)$/.test(k) ? 0.35 : 0.65))) this.head.add(k.split('@')[0]);
    // A section name that fills most of a deck sits under the real header, so it stays.
    for (const k of [...this.head]) { let below = 0, seen = 0; segs.forEach((l, i) => { const me = l.find(s => key(s.text) === k && s.y1 < pages[i].h * 0.25); if (!me) return; seen++; if (l.some(s => s.base < me.base - me.size * 0.5 && this.head.has(key(s.text)))) below++; }); if (below > seen / 2) this.head.delete(k); }
    segs.forEach((l, i) => {
      const t = l.filter(s => s.y1 < pages[i].h * 0.3 && !this.head.has(key(s.text)) && !MARK.test(s.text) && s.text.length < 80).sort((a, b) => Math.round((a.base - b.base) / 12) || a.x0 - b.x0);
      t.forEach((s, k) => { const q = key(s.text); if (!q) return; this.top.set(q, (this.top.get(q) || 0) + 1); if (k) after.set(q, (after.get(q) || 0) + 1); else lead.set(q, (lead.get(q) || 0) + 1); });
    });
    for (const [k, c] of lead) if (c >= 3 && c < N * 0.9 && (after.get(k) || 0) < c * 0.25) this.sections.add(k);
    for (const p of first) if (p) { for (const t of p.items) { chars += t.str.length; if (t.st.b) bold += t.str.length; } for (const f of p.pics) { const k = this.spot(f); rects.set(k, (rects.get(k) || 0) + 1); } }
    this.boldAll = bold > chars * 0.6; for (const [k, c] of rects) if (c >= 4) this.decor.add(k);
    // A deck without a name of its own is called what its first slide says.
    const p = pages[0], open = paragraphs(bridge(segments(p.items))).filter(q => !MARK.test(q.text) && q.y1 < p.h * 0.75 && q.text.length < 90).sort((a, b) => b.size - a.size || a.base - b.base);
    if (open[0] && p.chars < 500) { this.lead = open[0].text; const sub = open.find(q => q !== open[0] && q.size > open[0].size * 0.7 && q.base > open[0].base); this.title = sub && (this.lead + sub.text).length < 80 ? `${this.lead}: ${sub.text}` : this.lead; }
  }
  spot(f) { return [f.x0, f.y0, f.x1, f.y1].map(v => Math.round(v / 4)).join(); }

  // Slides that only build up to the next one are left to the finished slide.
  buildsUp(r, next) {
    if (!next || !r.items.length) return false; const has = new Set(next.items.map(t => t.str + '@' + Math.round(t.x0 / 3) + ',' + Math.round(t.base / 3))), ids = new Set(next.pics.map(f => f.id + this.spot(f)));
    return r.items.every(t => has.has(t.str + '@' + Math.round(t.x0 / 3) + ',' + Math.round(t.base / 3))) && r.pics.every(f => f.img ? f.id && f.id[0] === 'g' && ids.has(f.id + this.spot(f)) : next.pics.some(g => near(f, g, 0))) && !r.photo;
  }

  blocks(r, next) {
    if (this.buildsUp(r, next)) return [];
    const { n, w: PW, h: PH } = r, known = t => this.head.has(key(t)), W = f => f.x1 - f.x0, items = [], words = [];
    const pics = r.pics.filter(f => !this.decor.has(this.spot(f))).map(f => ({ ...f }));
    const segs = segments(r.items), title = new Set(segs.filter(s => s.y1 < PH * 0.3 && (this.top.get(key(s.text)) > 1)).flatMap(s => s.items));
    for (const s of segs) for (const t of s.items) if (!(known(s.text) || (s.y0 > PH * 0.88 || s.y1 < PH * 0.08) && /^[-–—\s]*(page\s*)?\d{1,4}(\s*(of|\/)\s*\d+)?[-–—\s]*$/i.test(s.text))) items.push(t);
    // Axis ticks and callouts stay with a drawing; words that only cross a picture are set as text.
    for (const f of pics) if (!f.img) for (const t of items) if (!title.has(t) && t.str.length < 22 && !MARK.test(t.str) && near(f, t, 8)) Object.assign(f, join(f, t));
    const inside = t => !title.has(t) && pics.some(f => (Math.min(f.x1, t.x1) - Math.max(f.x0, t.x0)) > W(t) * 0.85 && Math.min(f.y1, t.y1) - Math.max(f.y0, t.y0) > (t.y1 - t.y0) * 0.95);
    const math = formulas(items.filter(t => !inside(t))), inMath = new Set(math.flat());
    for (const t of items) if (!inside(t) && !inMath.has(t)) words.push(t);
    const kept = new Set([...inMath, ...items.filter(inside)].map(t => t.of || t)), hide = r.items.filter(t => !kept.has(t)).flatMap(t => t.ops || []);
    const fig = (b, o) => ({ type: 'fig', page: n, rect: b, aspect: (b.x1 - b.x0) / (b.y1 - b.y0), hide, slide: PW, ...o });
    const paras = paragraphs(bridge(segments(words))), parts = [];
    for (const p of paras) { const m = MARK.exec(p.text); p.runs = runsOf(p, this.boldAll); if (m) { p.li = m[1] || m[2]; let cut = m[0].length; while (cut > 0 && p.runs.length) { const q = p.runs[0], c = Math.min(cut, q.t.length); q.t = q.t.slice(c); cut -= c; if (!q.t) p.runs.shift(); } p.text = p.text.slice(m[0].length); } }
    // Titles: whatever leads the slide, then names seen at the top of other slides too.
    const line = (a, b) => Math.abs(a.base - b.base) < 14 ? a.x0 - b.x0 : a.base - b.base, heads = []; let rest = paras.filter(p => p.text.trim()).sort(line);
    while (rest.length && heads.filter(h => !this.sections.has(key(h.text))).length < 2) { const p = rest[0], to = heads.at(-1); if (to && /^→/.test(p.text) && Math.abs(to.base - p.base) < 14 && (to.text + p.text).length < 90) { to.text += ' ' + p.text; rest = rest.slice(1); continue; } const often = this.top.get(key(p.text)) > 1 || n === 1 && this.title.endsWith(p.text), row = heads.at(-1) && Math.abs(heads.at(-1).base - p.base) < 14; if (p.li || !/^[\p{L}\p{N}“‘"'¿(]/u.test(p.text) || row && !often || p.lines[0].y1 > PH * 0.3 || p.text.length > 100 || p.lines[0].cells > 1 && !p.text.includes('→') || heads.some(h => !this.sections.has(key(h.text))) && !often) break; heads.push(p); rest = rest.slice(1); }
    const out = [], body = rest, S = median(body.map(p => p.size)) || 20;
    for (const g of math) { const b = box(g), p = Math.min(10, S * 0.3); parts.push({ y: b.y0, x: b.x0, b: fig({ x0: Math.max(0, b.x0 - p), y0: Math.max(0, b.y0 - p), x1: Math.min(PW, b.x1 + p), y1: Math.min(PH, b.y1 + p) }, { math: true }), r: b }); }
    if (r.photo) pics.push({ x0: 0, y0: 0, x1: PW, y1: PH, img: true });
    const caps = new Set();
    for (const f of pics) {
      const beside = body.filter(p => mid(p) > f.y0 && mid(p) < f.y1), over = body.filter(p => near(f, p, -1)), under = body.filter(p => p.y0 >= f.y1 - 2 && p.y0 < f.y1 + p.size * 1.3 && Math.abs(p.x0 + p.x1 - f.x0 - f.x1) < W(f) * 0.25 && p.text.length < 90);
      const cap = [over, under].find(l => l.length === 1 && !l[0].li && l[0].text.length < 90 && !caps.has(l[0]))?.[0]; if (cap) caps.add(cap);
      parts.push({ y: Math.max(f.y0, ...beside.filter(p => p !== cap).map(p => p.y0 + 1)), x: f.x0, b: fig({ x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1 }, { raster: !!f.img }), r: f, cap });
    }
    const steps = []; for (const x of body.filter(p => p.li).map(p => p.tx).sort((a, b) => a - b)) if (!steps.length || x - steps.at(-1) > S * 0.95) steps.push(x);
    const text = p => { const b = { type: 'p', page: n, runs: p.runs, text: p.text.trim(), size: p.size, rag: true, tight: true }; if (p.li) { b.type = 'li'; b.mark = p.li; b.deep = Math.min(2, Math.max(0, steps.findLastIndex(x => p.tx >= x - 1))); } return b; };
    for (const p of body) if (!caps.has(p)) parts.push({ y: p.y0, x: p.x0, b: text(p), r: p, words: true });
    // Two columns of points are read one after the other.
    let cut = 0; for (const p of parts) { const x = p.r.x0 - 1, L = parts.filter(q => q.r.x1 <= x + 2), R = parts.filter(q => q.r.x0 >= x), n = l => l.filter(q => q.words).length; if (x > PW * 0.25 && L.length + R.length === parts.length && n(L) > 1 && n(R) > 1) { cut = x; break; } }
    parts.sort((a, b) => cut && (a.r.x0 >= cut) - (b.r.x0 >= cut) || (Math.abs(a.y - b.y) < S * 0.45 ? a.x - b.x : a.y - b.y));
    // Pictures side by side on the slide stay side by side.
    for (let i = 0; i < parts.length - 1; i++) { const a = parts[i], b = parts[i + 1], both = Math.min(a.r.y1, b.r.y1) - Math.max(a.r.y0, b.r.y0); if (a.words || b.words || a.b.math || b.b.math || (a.b.pals?.length || 0) > 1 || both < Math.min(a.r.y1 - a.r.y0, b.r.y1 - b.r.y0) * 0.5 || near(a.r, b.r, -4)) continue; const [l, r] = a.r.x0 < b.r.x0 ? [a, b] : [b, a]; l.b.pals = [...(l.b.pals || []), r.b, ...(r.b.pals || [])]; delete r.b.pals; l.caps = [...(l.caps || [l.cap]), ...(r.caps || [r.cap])].filter(Boolean); l.r = join(l.r, r.r); parts.splice(i--, 2, l); }
    for (const p of parts) { out.push(p.b); for (const c of p.caps || []) out.push({ ...text(c), type: 'cap' }); if (p.cap && !p.caps) out.push({ ...text(p.cap), type: 'cap' }); }

    const h = (p, level) => ({ type: 'h', level, page: n, text: p.text.trim(), runs: p.runs, rag: true }), top = [];
    if (n === 1 && this.lead) { const i = heads.findIndex(p => p.text === this.lead); if (i >= 0 && this.src.named === this.title) { heads.splice(i, 1); if (!out.length && heads.every(p => this.title.endsWith(p.text))) return []; } if (!heads.length && !out.length) return []; }
    if (heads.length && this.sections.has(key(heads[0].text))) { const s = heads.shift(); if (key(s.text) !== this.section) { this.section = key(s.text); this.path = []; top.push(h(s, 1)); } }
    else if (heads.length === 1 && n > 1 && !parts.length) { this.path = []; this.section = key(heads[0].text); top.push(h(heads.shift(), 1)); } // a divider slide
    heads.forEach((p, i) => { const k = key(p.text); if (this.path[i] === k) return; this.path = this.path.slice(0, i); this.path[i] = k; top.push(h(p, i ? 3 : 2)); });
    const list = [...top, ...out]; if (list.length) list[0].start = list; return list;
  }
}
