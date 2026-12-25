import '@fontsource/tinos/400.css'; import '@fontsource/tinos/400-italic.css'; import '@fontsource/tinos/700.css'; import '@fontsource/tinos/700-italic.css';
import './style.css';
import { openPdf } from './pdf.js';
import { PW, PH, Setter, loadFonts, paintLeaf, paintTitle, paintEnd, paintOriginal } from './page.js';
import { Stage } from './scene.js';
import { Book, W } from './book.js';
import { canvasTexture } from './textures.js';
import { foil, picture, coverArt } from './art.js';
import { store, idOf, prefs, savePrefs } from './store.js';
import { tools } from './tools.js';
import { shelf } from './shelf.js';
import { viewer } from './viewer.js';

const $ = id => document.getElementById(id);
const wait = ms => new Promise(r => setTimeout(r, ms));
let stage, book, hands, books, look, doc = null, spread = -1, side = 0, mode = 'book', theme = prefs.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'), queue = Promise.resolve(), pending = 0, loadId = 0, loading = false;
document.documentElement.dataset.theme = theme;
// Runs one thing at a time, after any page turns already asked for.
let changing = 0; const inTurn = f => { changing++; return queue = queue.then(f).catch(e => console.error(e)).finally(() => changing--); };
const still = async () => { book.letGo(); while (book.flights.length) { await wait(30); book.letGo(); } };

/* ---------- pages: which leaf is which, painted on demand ---------- */
const cache = new Map(), ready = new Map(), sheets = {};
const bodyCount = () => mode === 'original' ? doc.src.numPages : doc.set.leaves.length - (doc.copying ? 1 : 0);
const total = () => { const n = bodyCount() + 2; return n % 2 ? n : n + 1; };      // the last leaf is always a right-hand page
const lastSpread = () => mode === 'book' && doc.copying ? Math.floor(Math.max(0, bodyCount()) / 2) : (total() - 1) / 2;
const progress = (s = spread) => s <= 0 ? 0 : s / Math.max(1, mode === 'book' && doc.copying ? Math.max(lastSpread(), doc.src.numPages * 0.7) : lastSpread());
const paper = t => sheets[t] ??= [0, 1, 2].map(k => stage.baker.sheet(PW, PH, k * 3 + 2, t === 'dark'));
const blank = t => paper(t).face ??= { map: canvasTexture(paper(t)[2], stage.baker.aniso) };

function face(i) {
  const key = mode + theme + i; let e = cache.get(key);
  if (e) { cache.delete(key); cache.set(key, e); return e; }
  const d = doc, m = mode, t = theme;
  e = (async () => {
    const c = document.createElement('canvas'); c.width = PW; c.height = PH; const g = c.getContext('2d');
    const n = bodyCount(), o = { index: i, paper: paper(t)[(i >> 1) % 3], src: d.src, title: d.title, theme: t };
    if (i === 0) await paintTitle(g, { ...o, author: d.author, note: `${d.src.numPages} ${d.src.numPages === 1 ? 'page' : 'pages'}` });
    else if (i > n) paintEnd(g, { ...o, colophon: i === total() - 1 });
    else if (m === 'original') await paintOriginal(g, { ...o, page: i });
    else await paintLeaf(g, d.set.leaves[i - 1], o);
    const f = { index: i, mode: m, theme: t, map: canvasTexture(c, stage.baker.aniso), over: null }; stage.renderer.initTexture(f.map);
    if (cache.get(key) === e) { ready.set(key, f); hands.dress(f); } return f;
  })();
  e.index = i; e.kind = m + t; cache.set(key, e);
  e.catch(err => { console.warn('Page could not be painted', err); if (cache.get(key) === e) cache.delete(key); });
  return e;
}
const readyFace = i => ready.get(mode + theme + i);
// A page that fails to render still gets clean paper, never a hole.
const safe = i => face(i).catch(() => blank(theme));
function drop(k, e, ms = 2500) { cache.delete(k); ready.delete(k); e.then(f => setTimeout(() => { f.map.dispose(); f.over?.dispose(); }, ms), () => {}); }
function clearPages(test = () => true, ms) { for (const [k, e] of [...cache]) if (test(e)) drop(k, e, ms); }
function tidy() {
  const keep = i => Math.abs(i - spread * 2) < (stage.narrow ? 4 : 7);
  for (const [k, e] of [...cache]) { if (cache.size <= (stage.narrow ? 9 : 14)) break; if (e.kind !== mode + theme || !keep(e.index)) drop(k, e); }
}
async function warm() { // paint neighbours ahead, one per idle gap
  const s = Math.max(0, spread), d = doc;
  for (const i of [2 * s + 1, 2 * s + 2, 2 * s - 2, 2 * s - 3, 2 * s + 3, 2 * s + 4].slice(0, stage.narrow ? 4 : 6)) { if (doc !== d || Math.max(0, spread) !== s) return; if (i >= 0 && i <= 2 * lastSpread()) { await safe(i); await wait(30); } }
}

/* ---------- turning ---------- */
function go(dir) {
  if (!doc || loading || pending > 2) return; pending++;
  queue = queue.then(() => step(dir)).catch(e => console.error(e)).finally(() => pending--);
}
async function step(dir) {
  const single = stage.focusTarget && stage.narrow;
  if (single && spread >= 0) { // one page at a time on a phone
    if (dir > 0 && side === 0) { side = 1; aim(); hud(); remember(); return; }
    if (dir < 0 && side === 1 && spread > 0) { side = 0; aim(); hud(); remember(); return; }
  }
  await turnTo(spread + dir, dir > 0 ? 0 : 1);
}
// The three pages a turn needs: the lifted leaf's two sides, and what it uncovers.
const sides = to => { const lo = Math.min(spread, to), hi = Math.max(spread, to); return [2 * lo, 2 * hi - 1, to > spread ? 2 * to : to > 0 ? 2 * to - 1 : null]; };
function land(to, at) { spread = to; side = at; book.progress = progress(); aim(); hud(); tidy(); warm(); remember(); }
async function turnTo(to, at) {
  const dir = Math.sign(to - spread); if (!dir || to < -1 || to > lastSpread()) return hud();
  if (to === -1 || spread === -1) {
    await still(); if (to >= 0) await showStill(to); spread = to; book.openTarget = to === -1 ? 0 : 1; if (to === -1 && stage.focusTarget) setFocus(false); side = to > 0 ? at : 1; aim(); hud(); warm(); remember(); return;
  }
  while (book.flights.filter(f => !f.held).length > 2 || book.openTarget !== book.open) await wait(30);
  const f = await Promise.all(sides(to).map(i => i === null ? null : safe(i)));
  book.turn(dir, { front: f[0], back: f[1], under: f[2] }); land(to, at); await wait(160);
}
// Goes straight to a page, as one turn of however many leaves lie between.
function goTo(i) {
  if (!doc || loading) return; pending++;
  queue = queue.then(async () => { const to = Math.min(lastSpread(), Math.ceil(Math.max(0, i) / 2)), at = i > 0 && i % 2 ? 0 : 1; if (to === spread) { side = at; aim(); hud(); } else await turnTo(to, at); }).catch(e => console.error(e)).finally(() => pending--);
}
// A hand takes hold of a page. Turns asked for meanwhile wait until it lets go.
function hold(dir, peek) {
  const to = spread + dir; if (!doc || loading || pending || changing || spread < 0 || to < 0 || to > lastSpread() || book.open < 1) return null;
  const f = sides(to).map(i => i === null ? null : readyFace(i)); if (f.includes(undefined)) return null; // not painted yet
  const leaf = book.turn(dir, { front: f[0], back: f[1], under: f[2] }, { peek }); if (!leaf) return null; if (peek) return { leaf, end: () => book.release(leaf, false) };
  pending++; let free; queue = new Promise(r => free = r);
  return { leaf, end(over) { book.release(leaf, over); if (over) land(to, dir > 0 ? 0 : 1); pending--; free(); } };
}
async function showStill(s) {
  const [l, r] = await Promise.all([s > 0 ? safe(2 * s - 1) : null, safe(2 * s)]);
  book.setSpread(l, r); book.progress = progress(s); // the book may still be closed, so its own spread is not known yet
}
const aim = () => { stage.readX = stage.narrow ? (side ? W / 2 : -W / 2) : 0; };

/* ---------- opening a document ---------- */
async function load(data, name, id) {
  const mine = ++loadId; notice('Opening the book'); id ??= await idOf(data); books.want(id); const kept = id === 'sample' ? null : data.slice();
  let src;
  try { src = await openPdf(data); await src.survey(); }
  catch (e) {
    if (mine !== loadId) return false;
    notice(e?.name === 'PasswordException' ? 'This PDF is locked with a password. Save an unlocked copy and open that.' : 'That file could not be read as a PDF. Choose another file.', true); return false;
  }
  // Swapping books waits its turn behind page turns, and nothing else may turn meanwhile.
  const swap = queue.then(() => mine === loadId ? swapBook(src, name, id, kept) : src.destroy()).catch(e => { console.error(e); notice('This PDF could not be opened. Choose another file.', true); });
  queue = swap; await swap; return true;
}
async function swapBook(src, name, id, kept) {
  loading = true;
  try {
    await still(); if (doc) flush();
    const old = doc, title = (src.info.Title || '').trim(), rec = await store.get(id) || { id, marks: [], ribbon: null, place: null };
    const nice = !title || /\.(docx?|pptx?|key|odp|pdf|tex|indd|html?)$|^(untitled|microsoft word|powerpoint|slide 1$|about:blank)/i.test(title) ? src.deck?.title || name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() : title;
    const d = { src, id, rec, title: nice || 'Untitled', author: (src.info.Author || '').trim(), pages: [], set: null, copying: true, name }; src.named = d.title; d.set = new Setter(scale(), d.title);
    Object.assign(rec, { title: d.title, author: d.author, name, pages: src.numPages, at: Date.now() });
    clearPages(undefined, 4000); hands.clear(true);
    book.openTarget = 0; stage.setFocus(false); spread = -1; doc = d; hud();
    const back = rec.place && (rec.place.pg > 1 || rec.place.i > 1) ? rec.place : null; if (back) mode = back.mode || 'book';
    // To reopen at a place, everything up to that spread has to be set first.
    await copyUntil(d, () => d.set.leaves.length > 3 && (!back || mode === 'original' || (d.set.wid > (back.w ?? 0) || d.pages.length > back.pg + 2) && d.pages.length >= back.pg && lastSpread() >= Math.ceil(indexOf(back) / 2)));
    while (book.open > 0) await wait(30);
    book.setTitle(d.title, d.author, await foil(coverArt(d.title)).catch(() => null)); document.title = d.title;
    const i = back ? indexOf(back) : 0, s = Math.min(Math.ceil(i / 2), lastSpread()); await showStill(s); side = 1; aim(); hud();
    if (old) setTimeout(() => old.src.destroy(), 1500);
    await wait(old ? 500 : 900); await turnTo(s, i % 2 ? 0 : 1); book.progress = progress();
    copyUntil(d, () => false); prefs.last = id; savePrefs(); store.put(rec);
    if (kept) store.keep(id, kept.buffer).then(ok => { if (!ok && doc === d) notice('This book is open, but the browser would not keep a copy on the shelf.', true); });
  } finally { loading = false; }
}
const scale = () => (prefs.size || 1) * (stage.aspect < 0.95 ? 1.34 : 1);
// Reads pages in order; the book is usable long before a big file is finished.
async function copyUntil(d, enough) {
  while (d.pages.length < d.src.numPages && !enough()) {
    const n = d.pages.length + 1; let b = [];
    try { b = await d.src.blocks(n); await loadFonts(b.map(x => x.text || '').join('')); }
    catch (e) { console.warn('Page', n, 'could not be read', e); const { width: w, height: h } = await d.src.pdf.getPage(n).then(p => p.getViewport({ scale: 1 })).catch(() => ({ width: 612, height: 792 })); b = [{ type: 'fig', page: n, rect: { x0: 0, y0: 0, x1: w, y1: h }, aspect: w / h, whole: true }]; }
    if (doc !== d) return; d.pages.push(b); d.set.add(b);
    if (n % 4 === 0 || n === d.src.numPages) { hud(); notice(n < d.src.numPages && d.src.numPages > 12 ? `Setting page ${n} of ${d.src.numPages}` : ''); await wait(0); }
  }
  if (d.pages.length === d.src.numPages && d.copying) { d.set.finish(); if (!d.set.leaves.length) d.set.fresh(1); d.copying = false; book.progress = progress(); hud(); notice(''); warm(); hands.placed(true); }
}
async function openFile(file) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return notice('That is not a PDF. Choose a file ending in .pdf.', true);
  await load(new Uint8Array(await file.arrayBuffer()), file.name);
}
const sample = async () => { const r = await fetch('sample.pdf').catch(() => null); return r?.ok ? new Uint8Array(await r.arrayBuffer()) : null; };
async function openShelved(id) {
  if (doc?.id === id) return true; const data = id === 'sample' ? await sample() : await store.file(id); if (!data) return false;
  const rec = await store.get(id); return load(new Uint8Array(data), id === 'sample' ? 'Aesop’s Fables.pdf' : rec?.name || 'Book.pdf', id);
}

/* ---------- places ---------- */
const holds = (l, w) => l.items.some(it => it.k === 'line' ? it.l.ws.some(q => q.id === w) : it.k === 'cap' && it.drop.id === w);
const idsOf = l => { let a = Infinity, b = -1; for (const it of l?.items || []) for (const w of it.k === 'line' ? it.l.ws : it.k === 'cap' && it.drop.id !== undefined ? [it.drop] : []) if (w.id !== undefined) { a = Math.min(a, w.id); b = Math.max(b, w.id); } return [a, b]; };
const pageAt = i => i <= 0 ? 0 : mode === 'original' ? Math.min(i, doc.src.numPages) : doc.set.leaves[Math.min(i, doc.set.leaves.length) - 1].page;
// The leaf with a word on it. The numbers change when the reader learns to set a PDF
// better, so the leaf has to belong to the PDF page the word was on.
function leafWith({ pg, w }) { const L = doc.set.leaves, k = w >= 0 ? L.findIndex(l => holds(l, w)) : -1; return k >= 0 && L[k].page <= pg && L[k].pageEnd >= pg ? k + 1 : 0; }
// Where a place is now: by word if the text has been set again, else by PDF page.
function indexOf({ pg, w }) {
  if (pg <= 0) return 0; if (mode === 'original') return Math.min(pg, doc.src.numPages); const L = doc.set.leaves, i = leafWith({ pg, w }); if (i) return i;
  const k = L.findIndex(l => l.pageEnd >= pg); return k < 0 ? L.length : k + 1;
}
function placeAt(i) { const [a] = mode === 'book' && i > 0 ? idsOf(doc.set.leaves[i - 1]) : [Infinity]; return { i, pg: pageAt(i), w: a < Infinity ? a : undefined, mode }; }
const here = () => spread <= 0 ? { i: 0, pg: 0, mode } : placeAt(stage.narrow && stage.focusTarget && side ? 2 * spread : Math.min(2 * spread - 1, bodyCount() || 1));
let saving; const flush = () => { clearTimeout(saving); saving = 0; if (doc) store.put({ ...doc.rec, at: Date.now() }); };
function save() { clearTimeout(saving); saving = setTimeout(flush, 500); }
function remember() { if (!doc || loading || spread < 0) return; doc.rec.place = here(); save(); hands.placed(); }

/* ---------- switching view, theme and type size, keeping your place ---------- */
let left = null; // where the book was open when the original was asked for
// The PDF pages printed on the open spread rarely pair up as they do in the PDF,
// so the original opens at the pair that shows most of them.
function originalOf(p) {
  if (spread <= 0 || stage.narrow && stage.focusTarget) return p.pg; const n = new Map(); let best = p.pg;
  for (const l of [2 * spread - 1, 2 * spread].map(i => doc.set.leaves[i - 1])) for (let k = l?.page; k <= Math.max(l?.page, l?.pageEnd || 0); k++) if (k > 0) (n.get(Math.ceil(k / 2)) || n.set(Math.ceil(k / 2), new Set()).get(Math.ceil(k / 2))).add(k);
  for (const pair of n.values()) if (pair.size > (n.get(Math.ceil(best / 2))?.size || 0)) best = Math.min(...pair); return best;
}
function setMode(m) {
  if (!doc || m === mode) return;
  inTurn(async () => {
    await still(); const p = here();
    if (m === 'book' && doc.copying && p.pg >= doc.pages.length) return notice(`Page ${p.pg} is still being set. Try again in a moment.`, true);
    // Coming back without having gone anywhere returns to the very same page of the book.
    const back = m === 'book' && left?.doc === doc && left.spread === spread ? left.place : m === 'original' ? { pg: originalOf(p) } : p; left = null;
    mode = m; hands.clear(); hud();
    if (spread >= 0) { const i = indexOf(back); spread = Math.min(Math.ceil(i / 2), lastSpread()); side = spread === 0 || i % 2 === 0 ? 1 : 0; }
    if (m === 'original') left = { doc, spread, place: p };
    await showStill(Math.max(0, spread)); aim(); hud(); tidy(); warm(); remember();
  });
}
function setTheme(t) {
  if (t === theme) return; prefs.theme = t; savePrefs();
  inTurn(async () => {
    const drawing = await end(t); await still(); document.body.classList.add('changing'); await wait(180); theme = t; document.documentElement.dataset.theme = t; stage.setTheme(t); book.setTheme(t, blank(t), drawing); // everything at once
    if (doc) await showStill(Math.max(0, spread)); clearPages(e => e.kind !== mode + theme); document.body.classList.remove('changing'); hud(); if (doc) warm();
  });
}
const end = t => picture('oak', t === 'dark').catch(() => null);
function setSize(s) { if (s === (prefs.size || 1)) return; prefs.size = s; savePrefs(); reflow(); }
function setFocus(on) {
  if (on && spread < 0) go(1);
  stage.setFocus(on); hands.clear(); aim(); hud();
}
// A new type size means setting the whole text again.
function reflow() {
  inTurn(async () => {
    if (!doc) return; await still();
    const p = here(), d = doc, s = new Setter(scale(), d.title);
    // Copying may still be adding pages, so the length is read afresh each time round.
    for (let k = 0; k < d.pages.length; k++) { s.add(d.pages[k]); if (k % 12 === 11) await wait(0); }
    if (!d.copying) { s.finish(); if (!s.leaves.length) s.fresh(1); } d.set = s; clearPages(e => e.kind.startsWith('book'));
    if (mode === 'book') { if (spread > 0) { const i = indexOf(p); spread = Math.min(Math.ceil(i / 2), lastSpread()); side = i % 2 ? 0 : 1; } hands.clear(); await showStill(Math.max(0, spread)); aim(); }
    hud(); warm();
  });
}

/* ---------- interface ---------- */
let noteTimer; function notice(t, bad = false, act) {
  const n = $('notice'); clearTimeout(noteTimer); n.textContent = t; n.classList.toggle('on', !!t); n.classList.toggle('bad', bad);
  if (act) { const b = document.createElement('button'); b.textContent = act[0]; b.onclick = () => { notice(''); act[1](); }; n.append(b); } if (bad || act) noteTimer = setTimeout(() => notice(''), 7000);
}
function hud() {
  if (!doc) return; const last = lastSpread(), t = total(), focus = !!stage.focusTarget, single = focus && stage.narrow;
  const L = 2 * spread - 1, R = 2 * spread; let main, sub = '';
  if (spread < 0) { main = 'Cover'; }
  else {
    const shown = single ? [side ? R : L].filter(i => i >= 0) : spread === 0 ? [0] : [L, R]; if (!shown.length) shown.push(0);
    // The book counts its own pages; the original view keeps the PDF's numbers.
    const pp = [...new Set(shown.filter(i => i > 0 && i <= bodyCount()).map(pageAt))], of = doc.src.numPages, end = shown[0] === 0 ? 'Title page' : 'End';
    if (mode === 'original') { main = pp.length ? `${pp.join('–')} of ${of}` : end; if (pp.length) sub = `${matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'} a ${doc.src.deck ? 'slide' : 'page'} to enlarge it`; }
    else { main = `${shown.map(i => i + 1).join('–')} of ${t}${doc.copying ? '+' : ''}`; sub = pp.length ? `PDF page ${pp.join('–')} of ${of}` : end; }
  }
  $('count').textContent = main; $('sub').textContent = sub;
  $('prev').disabled = spread < 0; $('next').disabled = spread >= last && !(single && side === 0);
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode);
  for (const b of document.querySelectorAll('[data-theme-set]')) b.setAttribute('aria-pressed', b.dataset.themeSet === theme);
  for (const b of document.querySelectorAll('[data-size]')) b.setAttribute('aria-pressed', +b.dataset.size === (prefs.size || 1));
  $('focus').setAttribute('aria-pressed', focus); $('focus').querySelector('span').textContent = focus ? 'Step back' : 'Read'; $('focus').setAttribute('aria-label', focus ? 'Step back' : 'Read');
  document.body.classList.toggle('reading', focus);
  $('text').textContent = spread < 0 ? doc.title : [L, R].filter(i => i > 0).map(i => mode === 'book' ? leafText(i) : (doc.pages[i - 1] || []).map(b => b.text || '').join('\n')).join('\n');
}
const leafText = i => (doc.set.leaves[i - 1]?.items || []).map(it => it.k === 'line' ? it.l.ws.map(w => w.p.map(p => p.t).join('')).join(' ') : it.k === 'cap' ? it.drop.letter : '').join(' ');

function bind() {
  addEventListener('keydown', e => {
    if (e.target.closest?.('input, textarea, dialog')) return; if ((e.ctrlKey || e.metaKey) && e.key === 'f') { e.preventDefault(); return hands.panel('find'); } if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); return hands.undo(); }
    if (e.ctrlKey || e.metaKey || e.altKey) return; const onBtn = e.target.closest?.('button, summary');
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !onBtn)) { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
    else if (e.key === 'Home') goTo(0); else if (e.key === 'End' && doc) goTo(2 * lastSpread());
    else if (e.key === 'f' || e.key === 'r') setFocus(!stage.focusTarget); else if (e.key === 'Escape') { if (!hands.escape() && stage.focusTarget) setFocus(false); }
    else if (e.key === 'v') setMode(mode === 'book' ? 'original' : 'book'); else if (e.key === 'd') setTheme(theme === 'dark' ? 'light' : 'dark'); else if (e.key === 'g') hands.use('glass'); else if (e.key === 'c') hands.panel('contents'); else if (e.key === 'n') { e.preventDefault(); hands.panel('notes'); } else if (e.key === 'o' && doc) look.page(Math.max(1, here().pg)); else if (e.key === '/') { e.preventDefault(); hands.panel('find'); }
  });
  $('prev').onclick = () => go(-1); $('next').onclick = () => go(1); $('focus').onclick = () => setFocus(!stage.focusTarget);
  $('open').onclick = () => $('file').click(); $('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => setMode(b.dataset.mode);
  for (const b of document.querySelectorAll('[data-theme-set]')) b.onclick = () => setTheme(b.dataset.themeSet);
  for (const b of document.querySelectorAll('[data-size]')) b.onclick = () => { setSize(+b.dataset.size); hud(); };
  let depth = 0; const over = on => document.body.classList.toggle('dropping', on);
  addEventListener('dragenter', e => { e.preventDefault(); depth++; over(true); }); addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; over(false); } });
  addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); depth = 0; over(false); openFile(e.dataTransfer.files[0]); });
  addEventListener('pagehide', () => saving && flush()); document.addEventListener('visibilitychange', () => document.hidden && saving && flush());
  let was = stage.narrow, rt; stage.onresize = () => { aim(); hud(); clearTimeout(rt); rt = setTimeout(() => { if (stage.narrow !== was) { was = stage.narrow; reflow(); } }, 250); };
}

/* ---------- start ---------- */
const app = {
  get stage() { return stage; }, get book() { return book; }, get doc() { return doc; }, get spread() { return spread; }, get side() { return side; }, get mode() { return mode; }, get theme() { return theme; }, get loading() { return loading; }, get count() { return doc ? total() : 0; },
  ready, readyFace, go, goTo, hold, indexOf, leafWith, placeAt, here, save, notice, pageAt, openFile, openShelved, load, get look() { return look; }, get tool() { return hands.tool; },
};
async function start() {
  try { stage = new Stage($('view')); } catch (e) { document.body.classList.add('ready'); return notice('This reader needs WebGL, which is switched off or unavailable in this browser.', true); }
  notice('Setting out the book'); const first = sample(), drawing = end(theme); await Promise.all([loadFonts(), stage.init(theme)]);
  book = new Book(stage.baker); look = viewer(app); hands = tools(app); books = shelf(app); book.setTheme(theme, blank(theme), await drawing); book.mateOf = f => f?.index === undefined ? null : ready.get(f.mode + f.theme + (f.index ^ 1)); stage.scene.add(book.group);
  stage.update(0, 0); await stage.renderer.compileAsync(stage.scene, stage.camera);
  bind(); let last = performance.now();
  stage.renderer.setAnimationLoop(now => { const raw = now - last; last = now; const dt = Math.min(0.05, raw / 1000); hands.tick(dt); book.update(dt); stage.update(dt, book.open); stage.sunInto(book.u); stage.render(book.moving); if (raw < 200) stage.pace(raw); });
  if (import.meta.env.DEV) window.__reader = { app, stage, book, hands, store, go, goTo, setFocus, setMode, setTheme, setSize, load, get s() { return doc && { doc, spread, side, mode, theme, total: total(), copying: doc?.copying, pending: pending + changing, leaves: doc?.set.leaves, pages: doc?.pages }; }, face };
  document.body.classList.add('ready');
  // Someone coming back finds the book they were reading; otherwise the sample opens.
  if (prefs.last && prefs.last !== 'sample' && await openShelved(prefs.last)) return;
  const data = await first; if (data) await load(data, 'Aesop’s Fables.pdf', 'sample'); else notice('The sample book is missing. Open a PDF to begin.', true);
}
start();
