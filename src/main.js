import * as THREE from 'three';
import '@fontsource/alegreya/400.css'; import '@fontsource/alegreya/500.css'; import '@fontsource/alegreya/500-italic.css'; import '@fontsource/alegreya/700.css'; import '@fontsource/alegreya/400-italic.css'; import '@fontsource/alegreya/700-italic.css';
import '@fontsource/grenze-gotisch/600.css'; import '@fontsource/uncial-antiqua/400.css';
import './style.css';
import { openPdf } from './pdf.js';
import { PW, PH, Scribe, loadFonts, paintLeaf, paintTitle, paintEnd, paintOriginal } from './illuminate.js';
import { Stage } from './scene.js';
import { Book, W } from './book.js';
import { canvasTexture } from './textures.js';

const $ = id => document.getElementById(id);
const wait = ms => new Promise(r => setTimeout(r, ms));
let stage, book, parch, doc = null, spread = -1, side = 0, mode = 'illuminated', queue = Promise.resolve(), pending = 0, loadId = 0, loading = false;

/* ---------- pages: which leaf is which, painted on demand ---------- */
const cache = new Map();
const bodyCount = () => mode === 'original' ? doc.src.numPages : doc.scribe.leaves.length - (doc.copying ? 1 : 0);
const total = () => { const n = bodyCount() + 2; return n % 2 ? n : n + 1; };      // the last leaf is always a right-hand page
const lastSpread = () => mode === 'illuminated' && doc.copying ? Math.floor(Math.max(0, bodyCount()) / 2) : (total() - 1) / 2;
const progress = () => spread <= 0 ? 0 : spread / Math.max(1, mode === 'illuminated' && doc.copying ? Math.max(lastSpread(), doc.src.numPages * 0.7) : lastSpread());

function face(i) {
  const key = mode + i; let e = cache.get(key);
  if (e) { cache.delete(key); cache.set(key, e); return e; }
  const d = doc, m = mode;
  e = (async () => {
    const c = document.createElement('canvas'); c.width = PW; c.height = PH; const s = document.createElement('canvas'); s.width = PW / 2; s.height = PH / 2;
    const g = c.getContext('2d'), sg = s.getContext('2d'); sg.scale(0.5, 0.5); const parchment = parch[(i % 2) + (i % 4 > 1 ? 2 : 0)];
    const n = bodyCount(), o = { index: i, parchment, src: d.src };
    if (i === 0) paintTitle(g, sg, { title: d.title, author: d.author, note: `${d.src.numPages} ${d.src.numPages === 1 ? 'page' : 'pages'}, copied by candlelight`, parchment });
    else if (i > n) paintEnd(g, sg, { colophon: i === total() - 1, parchment, verso: i % 2 === 1 });
    else if (m === 'original') await paintOriginal(g, sg, { ...o, page: i });
    else await paintLeaf(g, sg, d.scribe.leaves[i - 1], o);
    const f = { map: canvasTexture(c, stage.baker.aniso), orm: canvasTexture(s, 2, false) };
    stage.renderer.initTexture(f.map); stage.renderer.initTexture(f.orm); return f;
  })();
  e.index = i; e.mode = m; cache.set(key, e);
  e.catch(err => { console.warn('Page could not be painted', err); if (cache.get(key) === e) cache.delete(key); });
  return e;
}
// A page that fails to render still gets clean parchment, never a hole.
const safe = i => face(i).catch(() => book.blankFaces[i % 2]);
function tidy() {
  const keep = i => Math.abs(i - spread * 2) < (stage.narrow ? 4 : 7);
  for (const [k, e] of cache) { if (cache.size <= (stage.narrow ? 9 : 14)) break; if (e.mode === mode && keep(e.index)) continue; cache.delete(k); e.then(f => setTimeout(() => { f.map.dispose(); f.orm.dispose(); }, 2500), () => {}); }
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
    if (dir > 0 && side === 0) { side = 1; aim(); hud(); return; }
    if (dir < 0 && side === 1 && spread > 0) { side = 0; aim(); hud(); return; }
  }
  const to = spread + dir; if (to < -1 || to > lastSpread()) return hud();
  if (to === -1 || spread === -1) {
    while (book.flights.length) await wait(30);
    if (to === 0) await showStill(0); spread = to; book.openTarget = to === -1 ? 0 : 1; if (to === -1 && stage.focusTarget) setFocus(false); side = 1; aim(); hud(); warm(); return;
  }
  while (book.flights.length > 2 || book.openTarget !== book.open) await wait(30);
  const lo = Math.min(spread, to), f = await Promise.all([safe(2 * lo), safe(2 * lo + 1), dir > 0 ? safe(2 * to) : to > 0 ? safe(2 * to - 1) : null]);
  book.turn(dir, { front: f[0], back: f[1], under: f[2] });
  spread = to; side = dir > 0 ? 0 : 1; book.progress = progress(); aim(); hud(); tidy(); warm(); await wait(160);
}
async function showStill(s) {
  const [l, r] = await Promise.all([s > 0 ? safe(2 * s - 1) : null, safe(2 * s)]);
  book.setSpread(l, r); book.progress = s <= 0 ? 0 : progress();
}
const aim = () => { stage.readX = stage.narrow ? (side ? W / 2 : -W / 2) : 0; };

/* ---------- opening a document ---------- */
async function load(data, name) {
  const id = ++loadId; notice('Opening the book');
  let src;
  try { src = await openPdf(data); await src.survey(); }
  catch (e) {
    if (id !== loadId) return;
    return notice(e?.name === 'PasswordException' ? 'This PDF is locked with a password. Save an unlocked copy and open that.' : 'That file could not be read as a PDF. Choose another file.', true);
  }
  // Swapping books waits its turn behind page turns, and nothing else may turn meanwhile.
  const swap = queue.then(() => id === loadId ? swapBook(src, name) : src.destroy()).catch(e => { console.error(e); notice('This PDF could not be opened. Choose another file.', true); });
  queue = swap; await swap;
}
async function swapBook(src, name) {
  loading = true;
  try {
  while (book.flights.length) await wait(30);
  const old = doc; const title = (src.info.Title || '').trim();
  const nice = !title || /\.(docx?|pdf|tex|indd|html?)$|^(untitled|microsoft word|about:blank)/i.test(title) ? name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() : title;
  const d = { src, title: nice || 'Untitled', author: (src.info.Author || '').trim(), pages: [], scribe: new Scribe(scale()), copying: true, name };
  for (const e of cache.values()) e.then(f => setTimeout(() => { f.map.dispose(); f.orm.dispose(); }, 4000), () => {}); cache.clear();
  book.openTarget = 0; stage.setFocus(false); spread = -1; doc = d; hud();
  await copyUntil(d, 3);
  while (book.open > 0) await wait(30);
  book.setTitle(d.title); await showStill(0); side = 1; aim(); hud();
  if (old) setTimeout(() => old.src.destroy(), 1500);
  await wait(old ? 500 : 900); await step(1);
  copyUntil(d, Infinity);
  } finally { loading = false; }
}
const scale = () => stage.aspect < 0.95 ? 1.34 : 1;
// Reads pages in order; the book is usable long before a big file is finished.
async function copyUntil(d, leaves) {
  while (d.pages.length < d.src.numPages && d.scribe.leaves.length <= leaves) {
    const n = d.pages.length + 1; let b = [];
    try { b = await d.src.blocks(n); await loadFonts(b.map(x => x.text || '').join('')); }
    catch (e) { console.warn('Page', n, 'could not be read', e); b = [{ type: 'fig', page: n, rect: { x0: 0, y0: 0, x1: 612, y1: 792 }, aspect: 612 / 792, whole: true }]; }
    if (doc !== d) return; d.pages.push(b); d.scribe.add(b);
    if (n % 4 === 0 || n === d.src.numPages) { hud(); notice(n < d.src.numPages && d.src.numPages > 12 ? `Copying page ${n} of ${d.src.numPages}` : ''); await wait(0); }
  }
  if (d.pages.length === d.src.numPages && d.copying) { d.scribe.finish(); if (!d.scribe.leaves.length) d.scribe.fresh(1); d.copying = false; book.progress = progress(); hud(); notice(''); warm(); }
}
async function openFile(file) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return notice('That is not a PDF. Choose a file ending in .pdf.', true);
  await load(new Uint8Array(await file.arrayBuffer()), file.name);
}

/* ---------- switching view, keeping your place ---------- */
const pageAt = i => i <= 0 ? 0 : mode === 'original' ? Math.min(i, doc.src.numPages) : doc.scribe.leaves[Math.min(i, doc.scribe.leaves.length) - 1].page;
const indexOf = p => { if (p <= 0) return 0; if (mode === 'original') return p; const k = doc.scribe.leaves.findIndex(l => l.pageEnd >= p); return k < 0 ? doc.scribe.leaves.length : k + 1; };
function setMode(m) {
  if (!doc || m === mode) return;
  queue = queue.then(async () => {
    while (book.flights.length) await wait(30);
    const p = spread <= 0 ? 0 : pageAt(stage.narrow && side ? 2 * spread : 2 * spread - 1);
    if (m === 'illuminated' && doc.copying && p >= doc.pages.length) return notice(`Page ${p} is still being copied out. Try again in a moment.`, true);
    mode = m; hud();
    if (spread >= 0) { const i = indexOf(p); spread = Math.min(Math.ceil(i / 2), lastSpread()); side = spread === 0 || i % 2 === 0 ? 1 : 0; }
    await showStill(Math.max(0, spread)); aim(); hud(); tidy(); warm();
  }).catch(e => console.error(e));
}
function setFocus(on) {
  if (on && spread < 0) go(1);
  stage.setFocus(on); aim(); hud();
}

/* ---------- HUD ---------- */
let noteTimer; function notice(t, bad = false) { const n = $('notice'); clearTimeout(noteTimer); n.textContent = t; n.classList.toggle('on', !!t); n.classList.toggle('bad', bad); if (bad) noteTimer = setTimeout(() => notice(''), 7000); }
function hud() {
  if (!doc) return; const last = lastSpread(), t = total(), focus = !!stage.focusTarget, single = focus && stage.narrow;
  const L = 2 * spread - 1, R = 2 * spread; let main, sub = '';
  if (spread < 0) { main = 'Cover'; }
  else {
    const shown = single ? [side ? R : L].filter(i => i >= 0) : spread === 0 ? [0] : [L, R]; if (!shown.length) shown.push(0);
    main = `${shown.map(i => i + 1).join('–')} of ${t}${doc.copying && mode === 'illuminated' ? '+' : ''}`;
    const pp = [...new Set(shown.filter(i => i > 0 && i <= bodyCount()).map(pageAt))]; if (pp.length) sub = `PDF page ${pp.join('–')} of ${doc.src.numPages}`; else sub = shown[0] === 0 ? 'Title page' : 'End';
  }
  $('count').textContent = main; $('sub').textContent = sub;
  $('prev').disabled = spread < 0; $('next').disabled = spread >= last && !(single && side === 0);
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode);
  $('focus').setAttribute('aria-pressed', focus); $('focus').querySelector('span').textContent = focus ? 'Step back' : 'Read'; $('focus').setAttribute('aria-label', focus ? 'Step back' : 'Read');
  document.body.classList.toggle('reading', focus);
  $('text').textContent = spread < 0 ? doc.title : [L, R].filter(i => i > 0).map(i => mode === 'illuminated' ? leafText(i) : (doc.pages[i - 1] || []).map(b => b.text || '').join('\n')).join('\n');
}
const leafText = i => (doc.scribe.leaves[i - 1]?.items || []).map(it => it.k === 'line' ? it.l.ws.map(w => w.p.map(p => p.t).join('')).join(' ') : it.k === 'cap' ? it.drop.letter : '').join(' ');

/* ---------- input ---------- */
function bind() {
  const cv = $('view'), pts = new Map(); let moved = 0, pinch = 0;
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.45), hit = new THREE.Vector3();
  const zone = e => { // the outer third of either page turns it
    ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), stage.camera); if (!ray.ray.intersectPlane(plane, hit)) return 0;
    if (Math.abs(hit.z) > 1.7) return 0; if (spread < 0) return hit.x > -0.3 && hit.x < W + 0.3 ? 1 : 0;
    if (stage.focusTarget && stage.narrow) return e.clientX > innerWidth * 0.74 ? 1 : e.clientX < innerWidth * 0.26 ? -1 : 0;
    const x = Math.abs(hit.x); return x > W * 0.62 && x < W + 0.35 ? Math.sign(hit.x) : 0;
  };
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) moved = 0; pinch = 0; });
  cv.addEventListener('pointermove', e => {
    stage.mouse.x = e.clientX / innerWidth * 2 - 1; stage.mouse.y = e.clientY / innerHeight * 2 - 1;
    const p = pts.get(e.pointerId); if (!p) { cv.style.cursor = zone(e) ? 'pointer' : 'grab'; return; }
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) stage.zoomBy(d / pinch); pinch = d; moved += 20; return; }
    if (moved > 6) { stage.orbit(dx, dy); cv.style.cursor = 'grabbing'; }
  });
  const up = e => { if (pts.delete(e.pointerId) && moved <= 6 && e.type === 'pointerup') { const z = zone(e); if (z) go(z); } pinch = 0; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); stage.zoomBy(Math.exp(-e.deltaY * 0.0011)); }, { passive: false });
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; const onBtn = e.target.closest?.('button');
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !onBtn)) { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
    else if (e.key === 'f' || e.key === 'r') setFocus(!stage.focusTarget); else if (e.key === 'Escape' && stage.focusTarget) setFocus(false);
    else if (e.key === 'v') setMode(mode === 'illuminated' ? 'original' : 'illuminated');
  });
  $('prev').onclick = () => go(-1); $('next').onclick = () => go(1); $('focus').onclick = () => setFocus(!stage.focusTarget);
  $('open').onclick = () => $('file').click(); $('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => setMode(b.dataset.mode);
  let depth = 0; const drop = on => document.body.classList.toggle('dropping', on);
  addEventListener('dragenter', e => { e.preventDefault(); depth++; drop(true); }); addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; drop(false); } });
  addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); depth = 0; drop(false); openFile(e.dataTransfer.files[0]); });
  let was = stage.narrow, rt; stage.onresize = () => { aim(); hud(); clearTimeout(rt); rt = setTimeout(() => { if (stage.narrow !== was) { was = stage.narrow; reflow(); } }, 250); };
}
// Larger lettering on narrow screens means setting the whole text again.
function reflow() {
  queue = queue.then(async () => {
    if (!doc) return; while (book.flights.length) await wait(60);
    const p = mode === 'illuminated' && spread > 0 ? pageAt(2 * spread - 1) : 0, d = doc, s = new Scribe(scale());
    // Copying may still be adding pages, so the length is read afresh each time round.
    for (let k = 0; k < d.pages.length; k++) { s.add(d.pages[k]); if (k % 12 === 11) await wait(0); }
    if (!d.copying) { s.finish(); if (!s.leaves.length) s.fresh(1); } d.scribe = s;
    for (const [k, e] of cache) if (e.mode === 'illuminated') { cache.delete(k); e.then(f => setTimeout(() => { f.map.dispose(); f.orm.dispose(); }, 2500), () => {}); }
    if (mode === 'illuminated') { if (spread > 0) { const i = indexOf(p); spread = Math.min(Math.ceil(i / 2), lastSpread()); side = i % 2 ? 0 : 1; } await showStill(Math.max(0, spread)); aim(); }
    hud(); warm();
  }).catch(e => console.error(e));
}

/* ---------- start ---------- */
async function start() {
  try { stage = new Stage($('view')); } catch (e) { document.body.classList.add('ready'); return notice('This reader needs WebGL, which is switched off or unavailable in this browser.', true); }
  notice('Lighting the candles'); const sample = fetch('sample.pdf').catch(() => null); await Promise.all([loadFonts(), stage.init()]);
  parch = [0, 1, 2, 3].map(k => stage.baker.parchment(PW, PH, k * 3 + 2, k % 2 === 1));
  const orm = document.createElement('canvas'); orm.width = orm.height = 4; const g = orm.getContext('2d'); g.fillStyle = 'rgb(0,215,0)'; g.fillRect(0, 0, 4, 4); const plain = canvasTexture(orm, 1, false);
  book = new Book(stage.baker, [0, 1].map(k => ({ map: canvasTexture(parch[k + 2], stage.baker.aniso), orm: plain }))); stage.scene.add(book.group);
  stage.update(0, 0); await stage.renderer.compileAsync(stage.scene, stage.camera);
  bind(); let last = performance.now();
  stage.renderer.setAnimationLoop(now => { const raw = now - last; last = now; const dt = Math.min(0.05, raw / 1000); book.update(dt); stage.update(dt, book.open); stage.render(book.moving); if (raw < 200) stage.pace(raw); });
  if (import.meta.env.DEV) window.__reader = { stage, book, go, setFocus, setMode, load, get s() { return doc && { doc, spread, side, mode, total: total(), copying: doc?.copying, pending, leaves: doc?.scribe.leaves, pages: doc?.pages }; }, face };
  const res = await sample;
  document.body.classList.add('ready');
  if (res?.ok) await load(new Uint8Array(await res.arrayBuffer()), 'The Lantern of the Scriptorium.pdf'); else notice('The sample book is missing. Open a PDF to begin.', true);
}
start();
