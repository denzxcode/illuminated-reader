// A closer look: one picture from the book, or a page of the PDF as it was made,
// flat on the screen in its own colours. Closing it leaves the book where it was.
const $ = id => document.getElementById(id), clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function viewer(app) {
  const box = $('viewer'), area = $('viewarea'), coarse = matchMedia('(pointer: coarse)');
  let cv = null, now = null, from = null, job = 0, z = 1, x = 0, y = 0, base = { w: 1, h: 1 }, sharp = 0;
  const term = () => app.doc.src.deck ? 'slide' : 'page';

  // `what` is { page } for a whole page, or { page, fig } for part of one.
  async function show(what) {
    const d = app.doc; if (!d) return; const mine = ++job; now = what; sharp = 0; z = 1; x = y = 0; label();
    if (!box.open) { box.showModal(); app.stage.glass.on = false; } area.classList.add('busy');
    const page = await d.src.pdf.getPage(what.page).catch(() => null); if (mine !== job) return; if (!page) return fail();
    const vp = page.getViewport({ scale: 1 }), r = what.fig && !what.fig.whole ? what.fig.rect : { x0: 0, y0: 0, x1: vp.width, y1: vp.height };
    Object.assign(what, { vp, r }); fit(); await draw(1, mine);
  }
  function fit() { // as large as the screen allows, without blowing a tiny picture up into a blur
    const { r } = now, pad = innerWidth < 700 ? 16 : 56, W = area.clientWidth - pad, H = area.clientHeight - (innerWidth < 700 ? 16 : 32), w = r.x1 - r.x0, h = r.y1 - r.y0, s = Math.min(W / w, H / h, now.fig ? 6 : 99);
    base = { w: w * s, h: h * s, s }; if (cv) place();
  }
  async function draw(k, mine) {
    const { r, vp, fig, page } = now, src = app.doc.src, want = base.s * k * Math.min(devicePixelRatio || 1, 2) * vp.width, width = Math.round(clamp(want, 300, coarse.matches ? 3000 : 4200)); sharp = k;
    let c; try { c = await src.render(page, width, fig?.hide); } catch (e) { console.warn('Page could not be drawn', e); } finally { src.forget(page, width, fig?.hide); }
    if (mine !== job) return; if (!c) return fail(); const q = c.width / vp.width, out = document.createElement('canvas'); out.width = Math.max(1, Math.round((r.x1 - r.x0) * q)); out.height = Math.max(1, Math.round((r.y1 - r.y0) * q));
    out.getContext('2d').drawImage(c, r.x0 * q, r.y0 * q, out.width, out.height, 0, 0, out.width, out.height); out.setAttribute('role', 'img'); out.setAttribute('aria-label', $('viewtitle').textContent);
    cv = out; area.replaceChildren(out); area.classList.remove('busy'); place();
  }
  const fail = () => { area.classList.remove('busy'); area.replaceChildren(Object.assign(document.createElement('p'), { textContent: `This ${term()} could not be drawn.` })); cv = null; };
  function place() {
    const w = base.w * z, h = base.h * z, mx = Math.max(0, (w - area.clientWidth) / 2 + 24), my = Math.max(0, (h - area.clientHeight) / 2 + 24); if (z <= 1.001) x = y = 0; x = clamp(x, -mx, mx); y = clamp(y, -my, my);
    Object.assign(cv.style, { width: w + 'px', height: h + 'px', transform: `translate(${x}px, ${y}px)` }); area.classList.toggle('zoomed', z > 1.001); $('zoomout').disabled = z <= 1.001; $('zoomin').disabled = z >= 6;
    if (z > 1.3 && sharp < 3) draw(3, job); // redrawn finely once it is looked at closely
  }
  function zoom(k, cx = innerWidth / 2, cy = innerHeight / 2) { // keeps the point under the finger still
    if (!cv) return; const b = area.getBoundingClientRect(), px = cx - b.left - b.width / 2, py = cy - b.top - b.height / 2, to = clamp(z * k, 1, 6), f = to / z; x = px - (px - x) * f; y = py - (py - y) * f; z = to; place();
  }
  function label() {
    const n = app.doc.src.numPages, pic = !!now.fig, T = term()[0].toUpperCase() + term().slice(1);
    $('viewtitle').textContent = pic ? `Picture from ${term()} ${now.page}` : `${T} ${now.page} of ${n}`; for (const [id, off] of [['viewprev', now.page <= 1], ['viewnext', now.page >= n]]) { $(id).hidden = pic; $(id).disabled = off; $(id).setAttribute('aria-label', `${id === 'viewprev' ? 'Previous' : 'Next'} ${term()}`); }
    const b = $('viewswap'); b.hidden = !pic && !from; b.textContent = pic ? `See the whole ${term()}` : 'Back to the picture'; b.disabled = !!now.fig?.whole;
  }
  const picture = fig => { from = fig; return show({ page: fig.page, fig }); }, page = n => { from = null; return show({ page: clamp(n, 1, app.doc.src.numPages) }); };
  const step = d => { if (!now.fig && now.page + d >= 1 && now.page + d <= app.doc.src.numPages) show({ page: now.page + d }); };
  $('viewswap').onclick = () => show(now.fig ? { page: now.page } : { page: from.page, fig: from }); $('viewprev').onclick = () => step(-1); $('viewnext').onclick = () => step(1); $('zoomin').onclick = () => zoom(1.6); $('zoomout').onclick = () => zoom(1 / 1.6); $('viewclose').onclick = () => box.close();
  box.addEventListener('close', () => { job++; cv = now = from = null; area.replaceChildren(); app.stage.glass.on = app.tool === 'glass'; });
  box.addEventListener('keydown', e => { const f = { ArrowRight: () => step(1), ArrowLeft: () => step(-1), '+': () => zoom(1.6), '=': () => zoom(1.6), '-': () => zoom(1 / 1.6), 0: () => zoom(0.01) }[e.key]; if (f && !e.ctrlKey && !e.metaKey) { e.preventDefault(); f(); } });

  const pts = new Map(); let moved = 0, start = 0, gap = 0, many = false;
  area.addEventListener('pointerdown', e => { if (e.button) return; area.setPointerCapture(e.pointerId); if (!pts.size) { moved = 0; many = false; start = e.clientX; } pts.set(e.pointerId, [e.clientX, e.clientY]); gap = 0; if (pts.size > 1) many = true; });
  area.addEventListener('pointermove', e => {
    const old = pts.get(e.pointerId); if (!old || !cv) return; const dx = e.clientX - old[0], dy = e.clientY - old[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.hypot(dx, dy);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoom(d / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); gap = d; x += dx / 2; y += dy / 2; place(); } else if (z > 1.001) { x += dx; y += dy; place(); }
  });
  const up = e => { if (!pts.delete(e.pointerId) || pts.size || e.type !== 'pointerup' || many) return; const d = e.clientX - start; if (moved < 8) { const b = cv?.getBoundingClientRect(); if (b && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) box.close(); } else if (z <= 1.001 && Math.abs(d) > 50) step(d < 0 ? 1 : -1); };
  area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up); area.addEventListener('dblclick', e => zoom(z > 1.001 ? 0.01 : 2.5, e.clientX, e.clientY));
  area.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false }); addEventListener('resize', () => { if (now?.r) fit(); });
  return { picture, page, close: () => box.open && box.close(), get open() { return box.open; }, get state() { return now && { page: now.page, picture: !!now.fig, z, w: cv?.width || 0, x, y }; } };
}
