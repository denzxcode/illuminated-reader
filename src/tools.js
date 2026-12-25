// Everything the reader's hands do: turning pages by their edge, the reading
// glass, pen and highlighter, selecting, finding, contents and the ribbon.
import * as THREE from 'three';
import { PW, PH, wordsOn, originalBox, frame, INK } from './page.js';
import { canvasTexture } from './textures.js';
import { W, H } from './book.js';
import { calm } from './scene.js';

const $ = id => document.getElementById(id), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const OW = 896, OH = Math.round(OW * PH / PW), PAGE = 1e5;
const norm = t => t.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/* ---------- words ---------- */
// All the letters in a row with the word each belongs to. Matching on letters
// alone survives hyphens, line breaks and the difference between the two views.
function lex(words) { const at = []; let s = ''; words.forEach((w, k) => { const n = norm(w.t); for (let i = 0; i < n.length; i++) at.push(k); s += n; }); return { s, at, words }; }
function pageWords(src, p) { // words of an original page, with their boxes
  const t = src.texts.get(p); if (!t) return []; if (t.words) return t.words; const b = originalBox(t.w / t.h), k = b.w / t.w, out = [];
  for (const it of t.items) { const cw = (it.x1 - it.x0) / it.str.length; for (const m of it.str.matchAll(/\S+/g)) out.push({ id: p * PAGE + out.length, pg: p, t: m[0], x: b.x + (it.x0 + m.index * cw) * k, y: b.y + it.y0 * k, w: m[0].length * cw * k, h: (it.y1 - it.y0) * k }); }
  return t.words = out;
}
const boxes = new WeakMap();
function rowsOf(words) { // neighbouring words on a line become one strip
  const out = []; for (const w of words) { const r = out.at(-1); if (r && Math.abs(r.y - w.y) < 4 && w.x >= r.x && w.x - r.x - r.w < w.h) r.w = Math.max(r.w, w.x + w.w - r.x); else out.push({ x: w.x, y: w.y, w: w.w, h: w.h }); } return out;
}

export function tools(app) {
  const { stage, book } = app, cv = $('view'); let tool = null, sel = null, hits = null, live = null, undo = [], dirty = new Set();
  const marks = () => app.doc?.rec.marks || [];

  function wordsAt(i) {
    const d = app.doc; if (!d || i < 1) return []; if (app.mode === 'original') return pageWords(d.src, i);
    const l = d.set.leaves[i - 1]; if (!l) return []; let w = boxes.get(l); if (!w || w.n !== l.items.length) { w = wordsOn(l, i).filter(w => w.id !== undefined); w.n = l.items.length; boxes.set(l, w); } return w;
  }
  function whole() { // the whole set text, for finding things in it
    const s = app.doc.set; if (s.lex?.n === s.leaves.length && s.lex.done === !app.doc.copying) return s.lex; const words = [];
    s.leaves.forEach((l, i) => { for (const it of l.items) { if (it.k === 'cap' && it.drop.id !== undefined) words.push({ t: it.drop.letter, id: it.drop.id, pg: it.drop.pg, i: i + 1 }); if (it.k === 'line') for (const w of it.l.ws) if (w.id !== undefined) words.push({ t: (w.pre || '') + w.p.map(p => p.t).join(''), id: w.id, pg: w.pg, i: i + 1, tight: w.tight }); } });
    const L = lex(words); L.n = s.leaves.length; L.done = !app.doc.copying; L.from = new Map(); L.at.forEach((k, c) => { const p = words[k].pg; if (!L.from.has(p)) L.from.set(p, c); }); return s.lex = L;
  }
  // A highlight remembers its own words, so it can be found again in either view.
  function around(pg, mode = app.mode) { if (mode === 'book') { const L = whole(); return { L, from: L.from.get(pg) ?? 0 }; } const src = app.doc.src; return { L: lex([...pageWords(src, pg), ...pageWords(src, pg + 1)]), from: 0 }; }
  function locate(m, mode) {
    if (!m.t) return null; const { L, from } = around(m.pg, mode); let best = -1, d = Infinity; for (let i = L.s.indexOf(m.t, Math.max(0, from - 400)); i >= 0 && i < from + 40000; i = L.s.indexOf(m.t, i + 1)) { const e = Math.abs(i - from - m.o); if (e < d) { d = e; best = i; } else break; }
    return best < 0 ? null : [L.words[L.at[best]].id, L.words[L.at[best + m.t.length - 1]].id];
  }
  // A pen line is kept beside a word, and knows the letters that follow, so it stays there
  // when the words are numbered anew. An older one without letters stays on its PDF page.
  function anchor(pg, w) { const { L, from } = around(pg, 'book'), c = L.at.findIndex(k => L.words[k].id === w); return c < 0 ? {} : { t: L.s.slice(c, c + 40), o: c - from }; }
  function wordOf(m) {
    const L = whole(), seen = L.found ??= new Map(), was = seen.get(m); if (was?.w === m.w) return was.id; let id = m.t ? locate(m, 'book')?.[0] : undefined;
    if (id === undefined) { let d = Infinity; for (const w of L.words) if (w.pg === m.pg && Math.abs(w.id - m.w) < d) { d = Math.abs(w.id - m.w); id = w.id; } } seen.set(m, { w: m.w, id }); return id;
  }
  function remark(k, [a, b]) {
    const first = Math.floor(a / PAGE), pg = app.mode === 'book' ? whole().words.find(w => w.id === a)?.pg : first; if (pg === undefined) return null; const { L, from } = around(pg);
    const s = L.at.findIndex(k => L.words[k].id >= a), e = L.at.findLastIndex(k => L.words[k].id <= b); if (s < 0 || e < s) return null; const w = L.words.slice(L.at[s], L.at[e] + 1);
    return { k, pg, t: L.s.slice(s, e + 1), o: s - from, say: said(w) };
  }
  // On a page without words a pen line belongs to the nth leaf set from its PDF page.
  const nth = i => { if (app.mode === 'original') return 0; const L = app.doc.set.leaves; let n = 0; while (i - 2 - n >= 0 && L[i - 2 - n].page === L[i - 1]?.page) n++; return n; };
  const onLeaf = (m, i) => app.pageAt(i) === m.pg && nth(i) === (m.n || 0);
  const said = w => w.reduce((s, q, i) => s + (i && !q.tight ? ' ' : '') + q.t, '');

  /* ---------- notes ---------- */
  // A note belongs to a highlight, or to a page and the first word on it.
  const noted = m => m.k !== 'ink' && !!m.note?.trim(), kept = () => marks().filter(m => m.k === 'note' ? noted(m) : m.k !== 'ink');
  const term = () => app.doc.src.deck ? 'slide' : 'PDF page', leafOf = m => {
    if (app.mode !== 'book') return app.indexOf(m); const L = app.doc.set.leaves, i = app.leafWith(m); if (i) return i; if (app.doc.copying && m.pg > (L.at(-1)?.page ?? 0) - 1) return -1;
    if (m.n >= 0) { const k = L.findIndex(l => l.page === m.pg); if (k >= 0 && L[k + m.n]?.page === m.pg) return k + m.n + 1; } return app.indexOf(m); // a page without words
  };
  let placedFlags = new Map(); const flags = i => { const k = app.mode + i; if (!placedFlags.has(k)) placedFlags.set(k, findFlags(i)); return placedFlags.get(k); };
  function findFlags(i) { // where the small note signs sit on a page
    const out = [], words = wordsAt(i), x = i % 2 ? 62 : PW - 62; for (const m of marks()) {
      if (!noted(m)) continue; let y = 150; if (m.k === 'note') { if (leafOf(m) !== i) continue; const w = app.mode === 'book' && words.find(w => w.id === m.w); if (w) y = w.y + w.h / 2; }
      else { const r = locate(m), w = r && words.find(w => w.id >= r[0]); if (!w || w.id > r[1]) continue; y = w.y + w.h / 2; } out.push({ m, x, y });
    }
    out.sort((a, b) => a.y - b.y).forEach((f, k) => { if (k) f.y = Math.max(f.y, out[k - 1].y + 66); }); return out;
  }
  function flag(g, { x, y }, ink, dark) { // a small sheet with a turned corner
    const w = 38, h = 46, c = 14; g.save(); g.translate(x - w / 2, y - h / 2); g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.lineTo(w, h - c); g.lineTo(w - c, h); g.lineTo(0, h); g.closePath(); g.fillStyle = dark ? '#1c1c1d' : '#f6f4ef'; g.fill(); g.strokeStyle = ink; g.lineWidth = 3; g.lineJoin = 'round'; g.stroke();
    g.beginPath(); g.moveTo(w, h - c); g.lineTo(w - c, h - c); g.lineTo(w - c, h); for (const d of [13, 22]) { g.moveTo(8, d); g.lineTo(w - 8, d); } g.stroke(); g.restore();
  }

  /* ---------- drawing marks on the page ---------- */
  function paint(g, i, f) {
    const dark = f.theme === 'dark', ink = INK[f.theme].ink, words = wordsAt(i), lo = words[0]?.id ?? 0, hi = words.at(-1)?.id ?? -1; let n = 0;
    const strip = ([a, b], draw) => { if (b < lo || a > hi) return; for (const r of rowsOf(words.filter(w => w.id >= a && w.id <= b))) { n++; draw(r); } };
    const wash = al => r => { g.fillStyle = dark ? `rgba(128,128,128,${al * 1.9})` : `rgba(30,30,32,${al * 1.5})`; g.beginPath(); const j = k => Math.sin(r.x * 0.37 + r.y * 0.11 + k * 2.1) * 2; g.moveTo(r.x - 7 + j(1), r.y + r.h * 0.04 + j(2)); g.lineTo(r.x + r.w + 7 + j(3), r.y + r.h * 0.04 + j(4)); g.lineTo(r.x + r.w + 6 + j(5), r.y + r.h * 0.92 + j(6)); g.lineTo(r.x - 6 + j(7), r.y + r.h * 0.92 + j(8)); g.fill(); };
    for (const m of marks()) {
      if (m.k === 'note') continue; if (m.k === 'ink') { if (m.v !== app.mode) continue; let x = 0, y = 0; if (m.w >= 0) { const id = wordOf(m), w = words.find(w => w.id === id); if (!w) continue; x = w.x; y = w.y; } else if (!onLeaf(m, i)) continue; n++; stroke(g, m.p, x, y, ink); continue; }
      const r = locate(m); if (r) strip(r, m.k === 'ul' ? r => { g.strokeStyle = ink; g.lineWidth = 3.2; g.lineCap = 'round'; g.beginPath(); const y = r.y + r.h * 0.86; g.moveTo(r.x - 2, y + 1); for (let x = 0; x <= r.w; x += 26) g.lineTo(r.x + x, y + Math.sin((r.x + x) * 0.021 + r.y) * 1.6); g.lineTo(r.x + r.w + 2, y); g.stroke(); } : wash(0.2));
    }
    if (hits) for (const h of app.mode === 'book' ? hits.list : hitsOn(i)) strip([h.a, h.b], hits.now?.a === h.a ? r => { wash(0.27)(r); g.strokeStyle = ink; g.lineWidth = 2.5; g.strokeRect(r.x - 8, r.y, r.w + 16, r.h * 0.95); } : wash(0.2));
    for (const f of flags(i)) { n++; flag(g, f, ink, dark); }
    if (sel) strip(sel, wash(0.2)); if (live?.i === i) { n++; stroke(g, live.p, 0, 0, ink); } return n;
  }
  function stroke(g, p, x, y, col) { // a pen line that thins as it speeds up
    g.strokeStyle = col; g.lineCap = g.lineJoin = 'round'; if (p.length < 4) { g.fillStyle = col; g.beginPath(); g.arc(x + p[0], y + p[1], 2.8, 0, 7); g.fill(); return; }
    let lw = 4.4; for (let i = 2; i < p.length; i += 2) { const d = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); lw += (clamp(5.6 - d * 0.075, 2.3, 5.4) - lw) * 0.3; g.lineWidth = lw; g.beginPath(); const mx = i > 2 ? (p[i - 4] + p[i - 2]) / 2 : p[0], my = i > 2 ? (p[i - 3] + p[i - 1]) / 2 : p[1]; g.moveTo(x + mx, y + my); g.quadraticCurveTo(x + p[i - 2], y + p[i - 1], x + (i + 2 < p.length ? (p[i - 2] + p[i]) / 2 : p[i]), y + (i + 2 < p.length ? (p[i - 1] + p[i + 1]) / 2 : p[i + 1])); g.stroke(); }
  }
  function dress(f) {
    if (!f || f.index === undefined || !app.doc) return; const any = f.index > 0 && (marks().length || sel || hits || live?.i === f.index);
    const c = f.canvas ??= any ? Object.assign(document.createElement('canvas'), { width: OW, height: OH }) : null; if (!c) return; const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, OW, OH); g.setTransform(OW / PW, 0, 0, OW / PW, 0, 0);
    if (!any || !paint(g, f.index, f)) { f.over?.dispose(); f.over = null; return; }
    if (!f.over) { f.over = canvasTexture(c, 1); f.over.generateMipmaps = false; f.over.minFilter = THREE.LinearFilter; } f.over.needsUpdate = true;
  }
  const redraw = (...is) => { placedFlags.clear(); for (const f of app.ready.values()) if (!is.length || is.includes(f.index)) dirty.add(f); };
  function add(m) { if (!m) return; marks().push(m); undo.push({ m, on: true }); changed(); }
  function take(m) { const l = marks(), i = l.indexOf(m); if (i < 0) return; l.splice(i, 1); undo.push({ m, on: false }); changed(); if (noted(m)) app.notice('Note removed', false, ['Undo', () => { if (!marks().includes(m)) add(m); }]); }
  function changed() { redraw(); app.save(); $('undo').disabled = !undo.length; if (open === 'notes') notes(); }
  function undoOne() { const u = undo.pop(); if (!u) return; const l = marks(); if (u.on) { const i = l.indexOf(u.m); if (i >= 0) l.splice(i, 1); } else l.push(u.m); changed(); }

  /* ---------- pointing at the page ---------- */
  const ray = new THREE.Raycaster(), v2 = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.45), hit = new THREE.Vector3();
  const aimRay = e => ray.setFromCamera(v2.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), stage.camera);
  const flat = e => { aimRay(e); return ray.ray.intersectPlane(plane, hit); };
  function pick(e) { // the spot on the printed page under the pointer
    if (app.spread < 0 || book.open < 1 || book.flights.some(f => !f.peek)) return null; aimRay(e); const on = [book.rightPage.front]; if (book.leftFace) on.push(book.leftPage.back);
    const h = ray.intersectObjects(on, false)[0]; return h ? { i: peek ? 2 * app.spread - (h.object === book.rightPage.front ? 0 : 1) : h.object.face?.index, // a lifted edge bares the next page, but the hand is still on this one
      x: h.uv.x * PW, y: (1 - h.uv.y) * PH } : null;
  }
  function wordNear(p, strict) {
    if (!p) return null; let best = null, d = Infinity; for (const w of wordsAt(p.i)) { const dy = Math.max(0, w.y - p.y, p.y - w.y - w.h), dx = Math.max(0, w.x - p.x, p.x - w.x - w.w), e = dy * 3 + dx; if (e < d) { d = e; best = w; } } return strict && d > 26 ? null : best;
  }
  // The picture, page or note under a tap. The page's outer edge still turns it.
  const rim = z => single() ? z : Math.abs(hit.x) > W * 0.8;
  function under(p, z) {
    if (!p || !(p.i > 0) || tool) return null; const f = flags(p.i).find(f => Math.abs(f.x - p.x) < 64 && Math.abs(f.y - p.y) < 48); if (f) return { note: f.m }; if (rim(z)) return null;
    if (app.mode === 'original') { const t = app.doc.src.texts.get(p.i), b = t && originalBox(t.w / t.h); return p.i <= app.doc.src.numPages && (!b || p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h) ? { page: p.i } : null; }
    const l = app.doc.set.leaves[p.i - 1], q = frame(p.i % 2 === 1), it = l?.items.find(t => t.k === 'fig' && p.x >= q.x + t.x && p.x <= q.x + t.x + t.w && p.y >= q.y + t.y && p.y <= q.y + t.y + t.h); return it ? { fig: it.fig } : null;
  }
  let opening; function visit(u, touch) { // a double click in the original view selects a word instead
    clearTimeout(opening); unpeek(); if (u.note) return openNotes(u.note); if (u.fig) return app.look.picture(u.fig); if (touch) app.look.page(u.page); else opening = setTimeout(() => app.look.page(u.page), 280);
  }
  const onScreen = (x, y, z) => (hit.set(x, y, z).project(stage.camera).x + 1) / 2 * innerWidth;
  const single = () => stage.focusTarget && stage.narrow;
  const zone = e => { // the outer part of either page turns it
    if (!flat(e) || Math.abs(hit.z) > H / 2 + 0.2) return 0; if (app.spread < 0) return hit.x > -0.3 && hit.x < W + 0.3 ? 1 : 0;
    if (single()) return e.clientX > innerWidth * 0.74 ? 1 : e.clientX < innerWidth * 0.26 ? -1 : 0;
    const x = Math.abs(hit.x); return x > W * 0.62 && x < W + 0.35 ? Math.sign(hit.x) : 0;
  };
  const row = () => clamp(hit.z / H + 0.5, 0, 1);

  /* ---------- gestures ---------- */
  const pts = new Map(); let g = null, pinch = 0, peek = null, press;
  const unpeek = () => { if (peek) { if (book.flights.includes(peek.leaf) && peek.leaf.peek) peek.end(); peek = null; } };
  function begin(e, dx, dy) { // decide what a drag means once it has moved a little
    const touch = e.pointerType !== 'mouse', focus = !!stage.focusTarget;
    if (g.word && !touch && focus && !g.margin) return selectFrom(g.word);
    if (focus && stage.view.zoom > 1.02) return 'pan';
    const dir = touch ? (g.onBook && Math.abs(dx) > Math.abs(dy) * 1.1 ? (dx < 0 ? 1 : -1) : 0) : g.zone && Math.sign(-dx) === g.zone ? g.zone : 0;
    if (dir && app.spread >= 0) {
      if (single() && (dir > 0 ? app.side === 0 : app.side === 1)) return 'slide'; unpeek();
      const h = app.hold(dir); if (h) { h.leaf.peek = false; g.hold = h; g.dir = dir; g.gain = touch ? Math.max(1, 2 * W / (0.8 * stage.visible.w)) : 1; g.z = clamp(g.at.z, -H / 2, H / 2); g.x0 = g.x = g.sx; g.edge = onScreen(...book.edge(h.leaf.t, dir > 0 ? 1 : 0), g.z); if (!touch) g.edge = clamp(g.edge, g.x0 - 46, g.x0 + 46); g.vx = 0; g.t = e.timeStamp; h.leaf.want = h.leaf.t; h.leaf.wantRow = clamp(g.z / H + 0.5, 0, 1); return 'page'; }
      if (touch) return 'slide';
    }
    return focus ? 'none' : 'orbit';
  }
  function selectFrom(w) { unpeek(); g.a = w; sel = [w.id, w.id]; redraw(); $('mark').hidden = true; return 'select'; }
  function carry(e) { // the held page's edge stays under the hand
    const f = g.hold.leaf, dt = Math.max(8, e.timeStamp - g.t) / 1000, x = e.clientX, to = g.edge + (x - g.x0) * g.gain; g.vx += ((x - g.x) / dt * g.gain * stage.reach - g.vx) * 0.4; g.x = x; g.t = e.timeStamp;
    f.want = clamp(book.reach(f, (ex, ey) => onScreen(ex, ey, g.z) > to), 0.004, 0.996);
  }
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; clearTimeout(press); clearTimeout(opening); if (pts.size > 1) { drop(e, true); g = { kind: 'pinch' }; return; } if (e.button) { g = null; return; }
    if (sel) { sel = null; $('mark').hidden = true; redraw(); g = { kind: 'none', dismissed: true }; if (e.pointerType !== 'mouse') return; }
    const p = pick(e), z = zone(e), focus = !!stage.focusTarget; g = { kind: '', dismissed: g?.dismissed, sx: e.clientX, sy: e.clientY, zone: z, at: hit.clone(), onBook: Math.abs(hit.x) < W + 0.3 && Math.abs(hit.z) < H / 2 + 0.3, margin: Math.abs(hit.x) > W * 0.9, word: focus ? wordNear(p, true) : null }; g.under = under(p, z);
    if (tool && tool !== 'glass' && p?.i > 0) { unpeek(); g.kind = tool; g.i = p.i; if (tool === 'pen') { live = { i: p.i, p: [p.x, p.y] }; redraw(p.i); } if (tool === 'light') { const w = wordNear(p, true); if (w) { selectFrom(w); g.kind = 'light'; } else g.kind = 'none'; } if (tool === 'erase' && e.pointerType === 'mouse') rub(p); return; }
    if (e.pointerType !== 'mouse' && g.word) press = setTimeout(() => { if (g && !g.kind) { g.kind = selectFrom(g.word); navigator.vibrate?.(12); } }, 420);
  });
  cv.addEventListener('pointermove', e => {
    stage.mouse.x = e.clientX / innerWidth * 2 - 1; stage.mouse.y = e.clientY / innerHeight * 2 - 1; const old = pts.get(e.pointerId);
    if (stage.glass.on) { stage.glass.x = e.clientX; stage.glass.y = e.pointerType === 'mouse' ? e.clientY : e.clientY - stage.glass.r - 26; }
    if (!old) return hover(e); if (!g) return; const dx = e.clientX - old[0], dy = e.clientY - old[1]; pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { stage.zoomBy(d / pinch); if (stage.focusTarget) stage.orbit(dx / 2, dy / 2); } pinch = d; return; }
    if (!g.kind) { const mx = e.clientX - g.sx, my = e.clientY - g.sy; if (Math.hypot(mx, my) < 7) return; clearTimeout(press); g.kind = begin(e, mx, my); }
    if (g.kind === 'orbit' || g.kind === 'pan') { stage.orbit(dx, dy); cv.style.cursor = 'grabbing'; }
    else if (g.kind === 'page') { carry(e); cv.style.cursor = 'grabbing'; }
    else if (g.kind === 'select' || g.kind === 'light') { const w = wordNear(pick(e)); if (w) { const a = Math.min(g.a.id, w.id), b = Math.max(g.a.id, w.id); if (sel?.[0] !== a || sel?.[1] !== b) { sel = [a, b]; redraw(); } } }
    else if (g.kind === 'pen') { for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const p = pick(q), l = live.p; if (p?.i === g.i && Math.hypot(p.x - l.at(-2), p.y - l.at(-1)) > 3) l.push(Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10); } redraw(g.i); }
    else if (g.kind === 'erase') rub(pick(e));
  });
  function drop(e, off) { // the end of a drag; `off` when a second finger turns it into a pinch
    clearTimeout(press); if (!g) return; const k = g.kind;
    if (off && (k === 'pen' || k === 'light' || k === 'select')) { live = null; sel = null; redraw(); g = null; return; }
    if (k === 'page') { const d = g.dir, x = 0.5 - g.hold.leaf.want, v = e.type === 'pointerup' && e.timeStamp - g.t < 90 ? g.vx : 0; g.hold.end(d > 0 ? v < -1.3 || v < 1.3 && x < 0 : v > 1.3 || v > -1.3 && x > 0); }
    if (k === 'slide' && e.type === 'pointerup' && Math.abs(e.clientX - g.sx) > 34) app.go(e.clientX < g.sx ? 1 : -1);
    if (k === 'select' && sel) offer(e); if (k === 'light' && sel) { add(remark('hl', sel)); sel = null; redraw(); }
    if (k === 'pen' && live) { const { i, p } = live; live = null; const w = app.mode === 'book' ? wordNear({ i, x: p[0], y: p[1] }) : null; add({ k: 'ink', v: app.mode, i, pg: app.pageAt(i), n: nth(i), w: w?.id, ...(w && anchor(w.pg, w.id)), p: p.map((q, n) => Math.round((q - (w ? n % 2 ? w.y : w.x : 0)) * 10) / 10) }); }
    g = null;
  }
  const up = e => {
    const was = g; if (!pts.delete(e.pointerId)) return; if (g?.kind === 'pinch') { if (!pts.size) g = null; return; }
    const tap = g && !g.kind; if (g?.kind === 'erase' && e.type === 'pointerup') rub(pick(e)); drop(e); if (tap && e.type === 'pointerup' && !was.dismissed) { if (e.detail !== 2 || !was.word) { const z = was.zone, u = was.under; if (u) visit(u, e.pointerType !== 'mouse'); else if (z && !(tool && tool !== 'glass')) app.go(z); } } cv.style.cursor = '';
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', unpeek);
  cv.addEventListener('dblclick', e => { if (!stage.focusTarget || tool) return; const w = wordNear(pick(e), true); if (w && !zone(e)) { sel = [w.id, w.id]; redraw(); offer(e); } });
  cv.addEventListener('wheel', e => { e.preventDefault(); if (stage.glass.on && !e.ctrlKey) stage.glass.m = clamp(stage.glass.m * Math.exp(-e.deltaY * 0.0009), 1.4, 4); else stage.zoomBy(Math.exp(-e.deltaY * 0.0011)); }, { passive: false });
  function hover(e) { // a page's edge lifts a little under the pointer
    if (e.pointerType !== 'mouse') return; let u; const z = zone(e), draw = tool && tool !== 'glass'; cv.style.cursor = stage.glass.on ? 'none' : draw ? 'crosshair' : (u = under(pick(e), z)) ? u.note ? 'pointer' : 'zoom-in' : z ? 'pointer' : stage.focusTarget && wordNear(pick(e), true) ? 'text' : stage.focusTarget && stage.view.zoom < 1.03 ? 'default' : 'grab';
    const want = z && !draw && app.spread >= 0 && Math.abs(hit.x) > W * 0.8 && !calm.matches && !single(); if (peek && (!want || peek.z !== z || !book.flights.includes(peek.leaf))) unpeek();
    if (want && !peek && !book.flights.length) { const h = app.hold(z, true); if (h) { peek = h; h.z = z; h.leaf.row = row(); } } if (peek) { peek.leaf.want = z > 0 ? 0.15 : 0.85; peek.leaf.wantRow = row(); }
  }
  function rub(p) {
    if (!p) return; const words = wordsAt(p.i), w = wordNear(p, true); for (const m of [...marks()].reverse()) {
      if (m.k === 'ink') { if (m.v !== app.mode) continue; const id = m.w >= 0 && wordOf(m), a = m.w >= 0 ? words.find(w => w.id === id) : onLeaf(m, p.i) ? { x: 0, y: 0 } : null; if (a) for (let i = 0; i < m.p.length; i += 2) if (Math.hypot(a.x + m.p[i] - p.x, a.y + m.p[i + 1] - p.y) < 24) return take(m); }
      else if (w && m.k !== 'note') { const r = locate(m); if (r && w.id >= r[0] && w.id <= r[1]) return take(m); }
    }
  }

  /* ---------- what to do with selected words ---------- */
  function chosen() { const L = app.mode === 'book' ? whole().words : [2 * app.spread - 1, 2 * app.spread].flatMap(wordsAt); return said(L.filter(w => w.id >= sel[0] && w.id <= sel[1])); }
  function offer(e) { const m = $('mark'); m.hidden = false; const b = m.getBoundingClientRect(); m.style.left = clamp(e.clientX - b.width / 2, 8, innerWidth - b.width - 8) + 'px'; m.style.top = clamp(Math.min(e.clientY, g?.sy ?? 1e4) - b.height - 24, 8, innerHeight - b.height - $('hud').offsetHeight - 14) + 'px'; }
  const finish = () => { sel = null; $('mark').hidden = true; redraw(); };
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText(chosen()); app.notice('Copied'); setTimeout(() => app.notice(''), 1400); } catch { app.notice('The browser would not allow copying.', true); } finish(); };
  $('hl').onclick = () => { add(remark('hl', sel)); finish(); }; $('ul').onclick = () => { add(remark('ul', sel)); finish(); };
  $('note').onclick = () => { const m = remark('hl', sel); finish(); if (!m) return; m.note = ''; add(m); openNotes(m); };
  $('orig').onclick = () => { const pg = app.mode === 'original' ? Math.floor(sel[0] / PAGE) : whole().words.find(w => w.id >= sel[0])?.pg; finish(); if (pg) app.look.page(pg); };

  /* ---------- tools ---------- */
  stage.glass = { on: false, x: innerWidth / 2, y: innerHeight * 0.42, r: innerWidth < 760 ? 88 : 128, m: 2.1 };
  function use(t) {
    tool = tool === t ? null : t; unpeek(); finish(); stage.glass.on = tool === 'glass'; if (tool === 'glass' && stage.glass.x > innerWidth) stage.glass.x = innerWidth / 2;
    const drawing = tool && tool !== 'glass'; $('pens').hidden = !drawing; $('glass').setAttribute('aria-pressed', tool === 'glass'); $('markup').setAttribute('aria-pressed', !!drawing); $('undo').disabled = !undo.length; stage.steady = !!drawing;
    for (const b of document.querySelectorAll('[data-pen]')) b.setAttribute('aria-pressed', b.dataset.pen === tool);
  }
  $('glass').onclick = () => use('glass'); $('markup').onclick = () => use(tool && tool !== 'glass' ? tool : 'pen'); for (const b of document.querySelectorAll('[data-pen]')) b.onclick = () => { if (tool !== b.dataset.pen) use(b.dataset.pen); }; $('undo').onclick = undoOne;

  /* ---------- side panel: contents and find ---------- */
  let open = null; const side = $('side'), el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  function panel(p) {
    open = open === p ? null : p; side.hidden = !open; stage.insetTarget = open ? 372 : 0; for (const n of ['contents', 'find', 'notes']) $(n).setAttribute('aria-pressed', open === n); $('type').removeAttribute('open'); if (open !== 'find') { if (hits) { hits = null; redraw(); } }
    $('seek').hidden = open !== 'find'; $('jump').hidden = open !== 'contents'; $('keep').hidden = true; $('sidetitle').textContent = { find: 'Find', notes: 'Notes' }[open] || 'Contents'; if (open === 'notes') notes(); if (open === 'find') { $('q').focus(); $('q').select(); find(); } if (open === 'contents') contents();
  }
  const label = i => app.mode === 'original' ? i || '' : i + 1, unset = pg => app.mode === 'book' && app.doc.copying && pg > (app.doc.set.leaves.at(-1)?.page ?? 0);
  const entry = (text, page, level, fn) => { const b = el('button', 'entry l' + level); b.append(el('span', '', text), el('i', '', page)); b.onclick = () => { fn(); if (innerWidth < 760) panel(open); }; return b; };
  async function contents() {
    const d = app.doc, list = $('list'); if (!d) return; const toc = await d.src.outline().catch(() => null); if (d !== app.doc || open !== 'contents') return; list.replaceChildren(); const rb = d.rec.ribbon, at = p => app.indexOf(p);
    const r = el('div', 'ribbon'), put = el('button', '', rb ? 'Move the ribbon here' : 'Lay the ribbon here'); put.disabled = app.spread < 0; put.onclick = () => { d.rec.ribbon = app.here(); app.save(); contents(); }; if (rb) { const go = el('button', '', `Go to the ribbon, page ${label(at(rb)) || 1}`); go.onclick = () => app.goTo(at(rb)); r.append(go); } r.append(put); list.append(r);
    const heads = toc ? toc.map(h => [h.text, app.mode === 'original' ? h.page : unset(h.page) ? null : app.indexOf({ pg: h.page }), h.level]) : d.set.heads.filter(h => h.level < 3).map(h => [h.text, app.mode === 'original' ? h.page : h.leaf, h.level]);
    if (heads.length) for (const [t, i, l] of heads) { const b = entry(t, i === null ? '' : label(i), l, () => app.goTo(i)); if (i === null) { b.disabled = true; b.title = 'Still being set'; } list.append(b); } else list.append(el('p', '', 'This PDF has no chapter headings.'));
  }
  const inOrder = l => [...l].sort((a, b) => a.pg - b.pg || (a.o ?? 0) - (b.o ?? 0)), spotOf = m => { if (m.k === 'note') return Math.max(1, leafOf(m)); if (app.mode === 'original') return m.pg; const r = locate(m); return r ? whole().words.find(w => w.id === r[0])?.i ?? 0 : 0; };
  let writing = null; function openNotes(m) { writing = m; if (open === 'notes') notes(); else panel('notes'); }
  function noteHere(i) { // a note about a whole page, kept beside its first word
    const at = app.placeAt(i), m = { k: 'note', pg: at.pg, w: at.w, note: '', o: 0, ...(app.mode === 'book' && at.w === undefined && { n: nth(i) }) }; if (at.w !== undefined) { const { L, from } = around(at.pg, 'book'), c = L.at.findIndex(k => L.words[k].id >= at.w); if (c >= 0) m.o = c - from; } marks().push(m); undo.push({ m, on: true }); app.save(); openNotes(m);
  }
  function notes() {
    const d = app.doc, list = $('list'); if (!d || open !== 'notes') return; for (const m of marks().filter(m => m.k === 'note' && !noted(m) && m !== writing)) marks().splice(marks().indexOf(m), 1);
    const top = list.scrollTop, r = el('div', 'ribbon'), s = app.spread, shown = (single() ? [app.side ? 2 * s : 2 * s - 1] : [2 * s - 1, 2 * s]).filter(i => i > 0 && i <= (app.mode === 'original' ? d.src.numPages : d.set.leaves.length)); list.replaceChildren(r);
    for (const i of shown) { const b = el('button', '', `Write a note on ${app.mode === 'original' ? term() : 'page'} ${label(i)}`); b.onclick = () => noteHere(i); r.append(b); } if (!shown.length) r.append(el('p', '', 'Open the book at a page to write a note on it.'));
    const all = inOrder(marks().filter(m => m.k !== 'ink')); if (!all.length) list.append(el('p', '', 'Select some words to highlight them or write a note about them. Everything you keep is listed here.'));
    let focus = null; for (const m of all) {
      const i = spotOf(m), li = el('section', 'noted'), head = entry(m.k === 'note' ? 'Whole page' : `“${m.say.length > 140 ? m.say.slice(0, 138) + '…' : m.say}”`, i ? label(i) : '', 1, () => app.goTo(i)), row = el('div', 'acts'); li.append(head);
      if (noted(m) || m === writing || m.k === 'note') {
        const t = el('textarea'); t.value = m.note || ''; t.rows = 2; t.placeholder = 'Your note'; t.setAttribute('aria-label', m.k === 'note' ? `Note on ${label(i)}` : `Note about “${m.say}”`); const grow = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
        t.oninput = () => { const was = noted(m); m.note = t.value; app.save(); grow(); if (was !== noted(m)) { redraw(); $('keep').hidden = !kept().length; } }; t.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); t.blur(); } }; t.onblur = () => { if (writing === m) writing = null; }; li.append(t); li.grow = grow; if (m === writing) focus = t;
      } else { const b = el('button', '', 'Add a note'); b.onclick = () => openNotes(m); row.append(b); }
      const x = el('button', '', 'Remove'); x.onclick = () => take(m); row.append(x); li.append(row); list.append(li);
    }
    for (const n of list.querySelectorAll('section')) n.grow?.(); $('keep').hidden = !kept().length; list.scrollTop = top; if (focus) { focus.focus({ preventScroll: true }); focus.scrollIntoView({ block: 'nearest' }); }
  }
  // Notes and highlights as a page of their own, under the book's own headings.
  function sheet() {
    const d = app.doc, out = el('article'), heads = d.set.heads.filter(h => h.level < 3), T = term(); out.append(el('h1', '', d.title), el('p', '', `Notes and highlights, ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`)); let was = '';
    for (const m of inOrder(kept())) {
      const w = m.k === 'note' ? m.w : locate(m, 'book')?.[0]; let one = '', two = ''; for (const h of heads) { if (w !== undefined ? h.w > w : h.page > m.pg) break; if (h.level === 1) { one = h.text; two = ''; } else two = h.text; }
      const head = [one, two].filter(Boolean).join(': '); if (head && head !== was) out.append(el('h2', '', was = head)); if (m.k !== 'note') out.append(el('blockquote', '', `“${m.say}” (${T} ${m.pg})`)); if (noted(m)) { const lines = m.note.trim().split(/\n+/); lines.forEach((l, k) => out.append(el('p', '', l + (m.k === 'note' && k === lines.length - 1 ? ` (${T} ${m.pg})` : '')))); }
    }
    return out;
  }
  const plain = a => [...a.children].map(n => (n.tagName === 'H2' ? '\n' : '') + n.textContent).join('\n\n').replace(/\n{4,}/g, '\n\n\n') + '\n';
  $('notes').onclick = () => panel('notes');
  $('copynotes').onclick = async () => { const a = sheet(); try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([a.outerHTML], { type: 'text/html' }), 'text/plain': new Blob([plain(a)], { type: 'text/plain' }) })]); app.notice('Copied. Paste it into any document.'); setTimeout(() => app.notice(''), 2600); } catch { app.notice('The browser would not allow copying. Save the notes as a file instead.', true); } };
  $('savenotes').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + plain(sheet())], { type: 'text/plain;charset=utf-8' })); a.download = `${app.doc.title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)}, notes.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  $('jump').onsubmit = e => { e.preventDefault(); const n = parseInt($('page').value, 10); if (n > 0) app.goTo(app.mode === 'original' ? Math.min(n, app.doc.src.numPages) : Math.min(n, app.count) - 1); };
  // Word breaks in the search have to fall on word breaks in the book.
  function search(L, q) { const parts = q.split(/\s+/).map(norm).filter(Boolean), s = parts.join(''), out = []; if (s.length < 2) return out; for (let i = L.s.indexOf(s); i >= 0 && out.length < 300; i = L.s.indexOf(s, i + 1)) { let c = i, ok = true; for (const p of parts.slice(0, -1)) { c += p.length; if (L.at[c] === L.at[c - 1]) ok = false; } if (ok) out.push([L.at[i], L.at[i + s.length - 1]]); } return out; }
  function hitsOn(i) { const w = pageWords(app.doc.src, i); return hits ? search(lex(w), hits.q).map(([a, b]) => ({ a: w[a].id, b: w[b].id })) : []; }
  let typing; function find() {
    const q = $('q').value.trim(), list = $('list'); list.replaceChildren(); if (!app.doc) return; if (norm(q).length < 2) { hits = null; redraw(); list.append(el('p', '', 'Type at least two letters.')); return; }
    const L = whole(), f = search(L, q); hits = { q, now: null, list: f.map(([a, b]) => ({ a: L.words[a].id, b: L.words[b].id, i: L.words[a].i, pg: L.words[a].pg, k: a, e: b })) }; redraw();
    list.append(el('p', '', (f.length ? `${f.length === 300 ? 'More than 300' : f.length} ${f.length === 1 ? 'place' : 'places'}` : 'Not found') + (app.doc.copying ? ' so far. The book is still being set.' : '.')));
    for (const h of hits.list) { const b = el('button', 'entry hit'), s = el('span'), W = L.words; s.append((h.k > 6 ? '… ' : '') + said(W.slice(Math.max(0, h.k - 6), h.k)) + ' ', el('b', '', said(W.slice(h.k, h.e + 1))), ' ' + said(W.slice(h.e + 1, h.e + 9)) + ' …'); const i = () => app.mode === 'original' ? h.pg : h.i; b.append(s, el('i', '', label(i()))); b.onclick = () => { hits.now = h; redraw(); app.goTo(i()); if (innerWidth < 760) { side.hidden = true; open = null; stage.insetTarget = 0; $('find').setAttribute('aria-pressed', false); } }; list.append(b); }
  }
  $('q').oninput = () => { clearTimeout(typing); typing = setTimeout(find, 160); }; $('q').onkeydown = e => { if (e.key === 'Enter' && hits?.list.length) { const l = hits.list, n = (l.indexOf(hits.now) + (e.shiftKey ? l.length - 1 : 1)) % l.length; $('list').querySelectorAll('.hit')[n]?.click(); $('list').querySelectorAll('.hit')[n]?.scrollIntoView({ block: 'nearest' }); $('q').focus(); } if (e.key === 'Escape') panel(open); };
  $('contents').onclick = () => panel('contents'); $('find').onclick = () => panel('find'); $('close').onclick = () => panel(open);
  addEventListener('pointerdown', e => { if (!e.target.closest('#type')) $('type').removeAttribute('open'); });

  return {
    dress, use, panel, undo: undoOne, get tool() { return tool; }, get sel() { return sel; }, get hits() { return hits; }, wordsAt, locate, wordOf,
    clear(all) { placedFlags.clear(); sel = null; live = null; clearTimeout(opening); if (all) { undo = []; writing = null; $('undo').disabled = true; app.look.close(); } $('mark').hidden = true; unpeek(); if (open) { const p = open; if (p === 'find') find(); else if (p === 'notes') notes(); else contents(); } }, placed(all) { placedFlags.clear(); if (all && marks().length) redraw(); if (open === 'contents') contents(); if (open === 'notes' && document.activeElement?.tagName !== 'TEXTAREA') notes(); },
    escape() { if (sel) return finish(), true; if (tool) return use(tool), true; if (open) return panel(open), true; if (hits) return hits = null, redraw(), true; return false; },
    tick() { if (dirty.size) { for (const f of dirty) dress(f); dirty.clear(); } },
  };
}
