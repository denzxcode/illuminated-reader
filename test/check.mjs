// node test/check.mjs [part of a name, or several: "undo|shelf"]   (needs `npm run dev -- --port 5199` running)
// End-to-end checks in headless Edge. Scenarios run side by side in separate pages.
import { chromium } from 'playwright-core';
const url = process.env.URL || 'http://localhost:5199/', only = process.argv[2];
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const settled = () => window.__reader?.s && !__reader.s.copying && __reader.s.spread >= 0 && !__reader.book.busy && __reader.s.pending === 0 && !__reader.app.loading;
const slow = () => { window.__lag = 450; const s = __reader.s.doc.src, f = s.blocks.bind(s); s.blocks = async n => { await new Promise(r => setTimeout(r, window.__lag)); return f(n); }; };
const isDoc = n => window.__reader?.s?.doc.src.numPages === n;
const at = p => p.evaluate(() => __reader.s.spread);
const ready = p => p.waitForFunction(settled, null, { timeout: 30000 });
const layouts = async p => { await ready(p); await p.setInputFiles('#file', 'test/layouts.pdf'); await p.waitForFunction(isDoc, 20); };
// Where a point of the open book is on screen: x and z in the book's own units.
const spot = (p, x, z) => p.evaluate(([x, z]) => { const { stage, book } = __reader, v = book.group.position.clone().set(x, book.root, z).project(stage.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [x, z]);
// The middle of the nth word on a page, on screen, in the reading view.
const wordAt = (p, page, n) => p.evaluate(([page, n]) => { const { stage, book, hands } = __reader, w = hands.wordsAt(page)[n], m = page % 2 ? book.leftPage : book.rightPage, u = (w.x + w.w / 2) / 1400, pos = m.pos.array, N = pos.length / 3, W = Math.abs(pos[(N - 1) * 3]), x = (page % 2 ? u - 1 : u) * W, v = book.group.position.clone().set(x, book.root, ((w.y + w.h / 2) / 1948 - 0.5) * pos[(N - 1) * 3 + 2] * 2).project(stage.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [page, n]);
const drag = async (p, a, z, up = true) => { await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move((a[0] + z[0]) / 2, (a[1] + z[1]) / 2, { steps: 6 }); await p.mouse.move(...z, { steps: 6 }); await p.waitForTimeout(300); if (up) await p.mouse.up(); };
const find = async (p, q) => { if (await p.isHidden('#seek')) await p.click('#find'); await p.fill('#q', q); await p.waitForTimeout(450); return p.textContent('#list p'); };
const tests = {
  async 'keys pressed while a book is loading do not hang it'(p, ok) {
    await p.waitForFunction(() => window.__reader); for (let i = 0; i < 12; i++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(120); }
    await p.waitForFunction(settled, null, { timeout: 15000 }); ok(await p.evaluate(() => __reader.s.leaves.length >= 8 && __reader.s.pages.length === 12), 'whole sample copied');
    await p.evaluate(() => { const old = __reader.s.doc, t = setInterval(() => { if (__reader.s.doc !== old) { __reader.go(1); if (++n > 20) clearInterval(t); } }, 5); let n = 0; }); // press the instant the new book exists
    await p.setInputFiles('#file', 'test/layouts.pdf');
    await p.waitForFunction(isDoc, 20, { timeout: 15000 }); await p.waitForFunction(settled, null, { timeout: 25000 });
  },
  async 'opening a second PDF during the first ends on the second'(p, ok) {
    await ready(p); await p.setInputFiles('#file', 'test/layouts.pdf'); await p.waitForTimeout(250); await p.setInputFiles('#file', 'public/sample.pdf');
    await p.waitForTimeout(3000); await p.waitForFunction(settled, null, { timeout: 25000 }); ok(await p.evaluate(isDoc, 12), 'second file is showing'); ok(await at(p) === 0, 'opened at its title page');
  },
  async 'turning a phone mid-copy does not block page turns'(p, ok) {
    await layouts(p); await p.evaluate(slow); await p.waitForFunction(() => __reader.s.spread === 0 && !__reader.book.busy);
    await p.setViewportSize({ width: 420, height: 860 }); await p.waitForTimeout(700); const copying = await p.evaluate(() => __reader.s.copying); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(1500);
    ok(copying, 'still copying'); ok(await at(p) === 1, 'page turned while copying');
  },
  async 'switching view mid-copy keeps your place'(p, ok) {
    await layouts(p); await p.evaluate(slow); await p.evaluate(() => { window.__lag = 6000; }); await p.waitForFunction(() => __reader.s.spread === 0 && !__reader.book.busy);
    await p.click('[data-mode=original]'); await p.waitForTimeout(400); for (let i = 0; i < 6; i++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(350); }
    await p.waitForFunction(() => __reader.s.pending === 0 && !__reader.book.busy); const was = await at(p); ok(await p.evaluate(() => __reader.s.copying), 'still copying'); await p.click('[data-mode=book]'); await p.waitForTimeout(700);
    const s = await p.evaluate(() => ({ m: __reader.s.mode, s: __reader.s.spread })); ok(s.m === 'original' && s.s === was, `stayed at spread ${was}, got ${s.m} ${s.s}`);
    await p.evaluate(() => { window.__lag = 0; }); await p.waitForFunction(() => !__reader.s.copying, null, { timeout: 20000 }); await p.click('[data-mode=book]'); await p.waitForTimeout(900); ok(await p.evaluate(() => { const q = __reader.s, l = q.leaves[2 * q.spread - 2]; return q.mode === 'book' && Math.abs(l.page - 11) <= 2; }), 'lands on the same PDF page once copied');
  },
  async 'every page of both books paints inside its frame, on white and on black'(p, ok) {
    await layouts(p); await p.waitForFunction(settled, null, { timeout: 25000 });
    const out = await p.evaluate(async () => { const { frame } = await import('/src/page.js'), f = frame(false); return __reader.s.leaves.flatMap((l, n) => l.items.filter(i => !(i.y >= 0 && i.y + (i.lh || i.h || 0) <= f.h + 4 && (i.k !== 'line' || i.l.x + i.l.nat <= f.w + 6 || i.l.nat <= i.l.W * 1.06))).map(i => `${n + 1}:${i.k}`)); }); ok(!out.length, 'outside the text frame: ' + out.slice(0, 5));
    for (const theme of ['light', 'dark']) for (const mode of ['book', 'original']) {
      await p.evaluate(([t, m]) => { __reader.setTheme(t); __reader.setMode(m); }, [theme, mode]); await p.waitForFunction(([t, m]) => __reader.s.theme === t && __reader.s.mode === m, [theme, mode]); await ready(p);
      const empty = await p.evaluate(async dark => { const bad = [], s = __reader.s, n = s.mode === 'book' ? s.leaves.length : s.doc.src.numPages; for (let i = 0; i < s.total; i++) { if (i > n && i < s.total - 1) continue; /* the one page left empty before the end */ const f = await __reader.face(i), d = f.map.image.getContext('2d').getImageData(100, 100, 1200, 1740).data; let ink = 0; for (let k = 0; k < d.length; k += 16) if (dark ? d[k] > 150 : d[k] < 110 && d[k + 2] < 110) ink++; if (ink < 300) bad.push(i); } return bad; }, theme === 'dark'); ok(!empty.length, `${theme} ${mode}: nothing printed on ${empty}`);
    }
  },
  async 'both rooms are lit on a phone as well as on a laptop'(p, ok) {
    await ready(p); for (const [theme, lo, hi] of [['light', 120, 245], ['dark', 12, 80]]) for (const [width, height] of [[390, 844], [1280, 760]]) {
      await p.evaluate(t => __reader.setTheme(t), theme); await p.waitForFunction(t => __reader.s.theme === t, theme); await p.setViewportSize({ width, height }); await ready(p); await p.waitForTimeout(2000); const png = (await p.screenshot()).toString('base64');
      const lum = await p.evaluate(async d => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 64, 64); const q = g.getImageData(0, 0, 64, 56).data; let t = 0; for (let k = 0; k < q.length; k += 4) t += q[k]; return t / (q.length / 4); }, png); ok(lum > lo && lum < hi, `${theme}, ${width}px wide: brightness ${lum.toFixed(0)}`);
    }
  },
  async 'broken files explain themselves and leave the book alone'(p, ok) {
    await ready(p); await p.setInputFiles('#file', { name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('nope') }); await p.waitForTimeout(900);
    ok((await p.textContent('#notice')).includes('could not be read'), 'message shown'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(1900); ok(await at(p) === 1, 'old book still turns');
  },
  async 'a page follows the hand, falls back if let go early, and turns if carried over'(p, ok) {
    await p.setViewportSize({ width: 1100, height: 700 }); await ready(p); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(500); await ready(p); await p.waitForTimeout(1500); const E = await p.evaluate(() => Math.abs(__reader.book.rightPage.pos.array.at(-3)));
    const from = await spot(p, E * 0.95, 0.3), near = await spot(p, E * 0.6, 0.3), far = await spot(p, -E * 0.6, 0.3);
    await drag(p, from, near, false); await p.waitForTimeout(500); const gap = await p.evaluate(x => { const { book, stage } = __reader, f = book.flights[0]; if (!f) return 999; const a = f.leaf.pos.array, R = a.length / 3, cols = __reader.book.rightPage.front.geometry.attributes.uv.array; let N = 1; while (cols[N * 2 + 1] === cols[1]) N++; let best = 1e9; for (let j = N - 1; j < R; j += N) { const v = book.group.position.clone().set(a[j * 3], a[j * 3 + 1], a[j * 3 + 2]).project(stage.camera); best = Math.min(best, Math.abs((v.x + 1) / 2 * innerWidth - x)); } return best; }, near[0]); ok(gap < 60, `page edge is ${gap.toFixed(0)}px from the pointer`);
    await p.waitForTimeout(200); await p.mouse.up(); await p.waitForTimeout(1500); ok(await at(p) === 1 && await p.evaluate(() => !__reader.book.busy && !__reader.s.pending), 'let go early: back where it was');
    await drag(p, from, far); await p.waitForTimeout(1500); ok(await at(p) === 2, 'carried over: turned'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(1800); ok(await at(p) === 3, 'keys still work afterwards');
    await p.mouse.move(...await spot(p, -E * 0.95, 0.3)); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(1800); ok(await at(p) === 2, 'clicking the left edge turns back');
  },
  async 'find reaches every match in both views'(p, ok) {
    await ready(p); const a = await find(p, 'fox'); ok(a.startsWith('9 '), 'book view: ' + a); ok((await find(p, 'a wily stratagem')).startsWith('1 '), 'a phrase across words'); ok((await find(p, 'stra tagem')).startsWith('Not'), 'a space in the search is a space in the book');
    await find(p, 'pitcher'); await p.click('#list .hit'); await p.waitForTimeout(2500); ok(await p.isHidden('#side'), 'panel out of the way on a small screen'); await p.click('#find'); ok(await p.isVisible('#side'), 'one tap brings it back'); ok(await p.evaluate(() => { const s = __reader.s, l = [2 * s.spread - 1, 2 * s.spread].map(i => s.leaves[i - 1]); return l.some(l => l?.items.some(i => i.k === 'line' && /pitcher/i.test(i.l.ws.map(w => w.p.map(q => q.t).join('')).join(' ')))); }), 'book opened where the word is');
    await p.click('[data-mode=original]'); await p.waitForTimeout(1500); ok((await find(p, 'fox')).startsWith('9 '), 'original view'); await p.click('#list .hit'); await p.waitForTimeout(2500); ok(await at(p) === 1, 'original page 2 opened'); ok(await p.evaluate(() => !!__reader.app.readyFace(2).over), 'match is marked on the page');
  },
  async 'highlights and pen lines survive a new text size, the other view and a reload'(p, ok) {
    await p.setViewportSize({ width: 1300, height: 800 }); await ready(p); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400); await ready(p); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(600); await ready(p); await p.click('#focus'); await p.waitForTimeout(2600);
    await drag(p, await wordAt(p, 3, 12), await wordAt(p, 3, 17)); const want = await p.evaluate(() => __reader.hands.wordsAt(3).slice(12, 18).map(w => w.t).join(' ')); await p.click('#hl'); const say = await p.evaluate(() => __reader.s.doc.rec.marks[0]?.say); ok(say === want, `marked "${say}", wanted "${want}"`);
    await p.click('#markup'); const a = await wordAt(p, 3, 20); await drag(p, a, [a[0] + 60, a[1] + 30]); ok(await p.evaluate(() => __reader.s.doc.rec.marks.length === 2), 'pen line kept'); await p.click('#undo'); ok(await p.evaluate(() => __reader.s.doc.rec.marks.length === 1), 'undo'); await drag(p, a, [a[0] + 60, a[1] + 30]); await p.click('#markup');
    const shown = () => p.evaluate(() => { const { hands, s } = __reader, r = hands.locate(s.doc.rec.marks[0]); if (!r) return ''; const n = s.mode === 'book' ? s.leaves.length : s.doc.src.numPages; for (let i = 1; i <= n; i++) { const w = hands.wordsAt(i).filter(w => w.id >= r[0] && w.id <= r[1]); if (w.length) return w.map(w => w.t).join(' '); } return ''; });
    await p.evaluate(() => __reader.setSize(1.45)); await p.waitForTimeout(1200); ok(await shown() === want, 'larger text: ' + await shown()); await p.click('[data-mode=original]'); await p.waitForTimeout(1500); ok((await shown()).replace(/\s/g, '') === want.replace(/\s/g, ''), 'original view: ' + await shown());
    await p.waitForTimeout(700); await p.reload(); await ready(p); ok(await p.evaluate(() => __reader.s.doc.rec.marks.length === 2 && __reader.s.mode === 'original'), 'still there after a reload, in the same view'); ok(await shown() !== '', 'and still on the page');
  },
  async 'the shelf remembers books, places and the ribbon, and can undo a removal'(p, ok) {
    await layouts(p); await p.waitForFunction(settled, null, { timeout: 25000 }); await p.evaluate(() => __reader.goTo(9)); await p.waitForTimeout(700); await ready(p); await p.click('#contents'); await p.click('.ribbon button:last-child'); await p.click('#close'); await p.waitForTimeout(800); const was = await at(p);
    await p.reload(); await p.waitForFunction(isDoc, 20, { timeout: 25000 }); await ready(p); ok(await at(p) === was, `reopened at spread ${await at(p)}, was ${was}`); ok(await p.evaluate(() => !!__reader.s.doc.rec.ribbon), 'ribbon kept');
    await p.click('#shelfbtn'); await p.waitForSelector('#books li:nth-child(2)'); await p.click('#books li:nth-child(2) .book'); await p.waitForFunction(isDoc, 12, { timeout: 20000 }); await ready(p);
    await p.click('#shelfbtn'); await p.waitForSelector('.remove'); await p.click('.remove'); ok(await p.locator('#books li').count() === 1, 'removed from the shelf'); await p.click('#shelfnote button'); await p.waitForTimeout(400); ok(await p.locator('#books li').count() === 2, 'undo puts it back');
    await p.click('.remove'); await p.waitForTimeout(7600); ok(await p.evaluate(async () => (await __reader.store.list()).length === 1), 'gone for good afterwards');
  },
  async 'changing the paper keeps the page and changes the whole room'(p, ok) {
    await ready(p); await p.evaluate(() => __reader.goTo(6)); await p.waitForTimeout(700); await ready(p); const was = await at(p); await p.click('#type summary'); await p.click('[data-theme-set=dark]'); await p.waitForFunction(() => __reader.s.theme === 'dark'); await ready(p);
    ok(await at(p) === was, 'same page'); ok(await p.evaluate(() => document.documentElement.dataset.theme === 'dark' && __reader.book.theme === 'dark' && __reader.book.rightPage.front.face.theme === 'dark'), 'page, book and interface all black'); await p.reload(); await ready(p); ok(await p.evaluate(() => __reader.s.theme === 'dark'), 'remembered');
  },
  async 'a second finger cancels what the first one started'(p, ok) {
    await p.setViewportSize({ width: 1300, height: 800 }); await ready(p); await p.evaluate(() => __reader.goTo(3)); await p.waitForTimeout(700); await ready(p); await p.click('#focus'); await p.waitForTimeout(2600); await p.click('#markup');
    const c = await p.context().newCDPSession(p), [x, y] = await wordAt(p, 3, 20), pts = (...l) => l.map(([x, y], id) => ({ x, y, id })), touch = (type, ...l) => c.send('Input.dispatchTouchEvent', { type, touchPoints: pts(...l) });
    const pinch = async () => { await touch('touchStart', [x, y]); await p.waitForTimeout(60); await touch('touchStart', [x, y], [x + 120, y + 40]); for (const i of [1, 2, 3, 4, 3, 2, 1, 0]) await touch('touchMove', [x - i * 4, y], [x + 120 + i * 4, y + 40]); /* out and back, so the page ends where it was */ await touch('touchEnd'); await p.waitForTimeout(200); }, count = () => p.evaluate(() => __reader.s.doc.rec.marks.length);
    for (const t of ['pen', 'light']) { await p.click(`[data-pen=${t}]`); await pinch(); ok(await count() === 0, `${t}: pinching left ${await count()} marks`); }
    await p.click('[data-pen=pen]'); await touch('touchStart', [x, y]); await touch('touchMove', [x + 20, y + 10]); await touch('touchMove', [x + 40, y + 14]); await touch('touchEnd'); await p.waitForTimeout(200); ok(await count() === 1, 'one finger still draws');
    await p.click('[data-pen=erase]'); await pinch(); ok(await count() === 1, 'pinching with the eraser rubs nothing out'); await touch('touchStart', [x + 20, y + 10]); await p.waitForTimeout(60); await touch('touchEnd'); await p.waitForTimeout(200); ok(await count() === 0, 'a tap with the eraser does');
  },
  async 'undo never brings marks from one book into another'(p, ok) {
    await p.setViewportSize({ width: 1300, height: 800 }); await ready(p); await p.evaluate(() => __reader.goTo(3)); await p.waitForTimeout(700); await ready(p); await p.click('#focus'); await p.waitForTimeout(2600); await p.click('#markup');
    const a = await wordAt(p, 3, 20); await drag(p, a, [a[0] + 60, a[1] + 20]); await p.click('[data-pen=erase]'); await drag(p, a, [a[0] + 60, a[1] + 20]); ok(await p.evaluate(() => __reader.s.doc.rec.marks.length === 0), 'rubbed out');
    await p.setInputFiles('#file', 'test/layouts.pdf'); await p.waitForFunction(isDoc, 20); await ready(p); await p.keyboard.press('Control+z'); await p.waitForTimeout(200); ok(await p.evaluate(() => __reader.s.doc.rec.marks.length === 0), 'the new book has no marks');
  },
  async 'a removed book comes back if it is opened again, and closing the page finishes a removal'(p, ok) {
    const kept = () => p.evaluate(async () => (await __reader.store.list()).filter(r => r.id !== 'sample').length);
    await layouts(p); await ready(p); await p.evaluate(() => __reader.app.openShelved('sample')); await p.waitForFunction(isDoc, 12, { timeout: 20000 }); await ready(p);
    await p.click('#shelfbtn'); await p.click('.remove'); await p.click('#shelfclose'); await p.setInputFiles('#file', 'test/layouts.pdf'); await p.waitForFunction(isDoc, 20); await ready(p); await p.waitForTimeout(7600); ok(await kept() === 1, 'opened again: still on the shelf');
    ok(await p.evaluate(async () => !!await __reader.store.file(__reader.s.doc.id)), 'and its file is still there');
    await p.evaluate(() => __reader.app.openShelved('sample')); await p.waitForFunction(isDoc, 12, { timeout: 20000 }); await ready(p); await p.click('#shelfbtn'); await p.click('.remove'); await p.reload(); await ready(p); ok(await kept() === 0, 'removed, then the page closed at once: gone');
  },
  async 'contents offers a chapter only once it is set'(p, ok) {
    const { PDFDocument, PDFName, PDFHexString } = await import('pdf-lib'), { readFileSync } = await import('node:fs'), d = await PDFDocument.load(readFileSync('test/layouts.pdf')), x = d.context, top = x.nextRef(), at = [1, 8, 14, 19], refs = at.map(() => x.nextRef());
    at.forEach((n, i) => x.assign(refs[i], x.obj({ Title: PDFHexString.fromText('Part ' + n), Parent: top, Dest: [d.getPage(n - 1).ref, 'Fit'], ...(i ? { Prev: refs[i - 1] } : {}), ...(i < 3 ? { Next: refs[i + 1] } : {}) }))); x.assign(top, x.obj({ Type: 'Outlines', First: refs[0], Last: refs[3], Count: 4 })); d.catalog.set(PDFName.of('Outlines'), top);
    await ready(p); await p.setInputFiles('#file', { name: 'parts.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await d.save()) }); await p.waitForFunction(isDoc, 20); await p.evaluate(slow); await p.evaluate(() => { window.__lag = 3000; }); await p.waitForFunction(() => __reader.s.spread === 0 && !__reader.book.busy); await p.click('#contents'); await p.waitForTimeout(500);
    const last = () => p.locator('#list button', { hasText: 'Part 19' }); ok(await p.evaluate(() => __reader.s.copying), 'still copying'); ok(await last().isDisabled(), 'a chapter not set yet waits'); ok(await p.locator('#list button', { hasText: 'Part 1' }).first().isEnabled(), 'a chapter already set is ready');
    await p.evaluate(() => { window.__lag = 0; }); await ready(p); await p.waitForTimeout(500); ok(await last().isEnabled(), 'ready once set'); await last().click(); await p.waitForTimeout(700); await ready(p); ok(await p.evaluate(() => { const s = __reader.s; return [2 * s.spread - 1, 2 * s.spread].some(i => s.leaves[i - 1]?.page === 19 || s.leaves[i - 1]?.pageEnd === 19); }), 'and opens at the chapter');
  },
  async 'a pen line on a picture page stays with the picture when the text is set again'(p, ok) {
    const { PDFDocument } = await import('pdf-lib'), { createCanvas } = await import('@napi-rs/canvas'), { readFileSync } = await import('node:fs'), d = await PDFDocument.load(readFileSync('test/layouts.pdf')), im = createCanvas(600, 780), g = im.getContext('2d'); g.fillStyle = '#ddd'; g.fillRect(0, 0, 600, 780); g.fillStyle = '#333'; g.fillRect(150, 200, 300, 300);
    d.insertPage(7, [600, 780]).drawImage(await d.embedPng(im.toBuffer('image/png')), { x: 0, y: 0, width: 600, height: 780 }); // a scanned page, with no words on it
    await p.setViewportSize({ width: 1300, height: 800 }); await ready(p); await p.setInputFiles('#file', { name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await d.save()) }); await p.waitForFunction(isDoc, 21); await ready(p); const pic = () => p.evaluate(() => __reader.s.leaves.findIndex(l => l.items.length === 1 && l.items[0].fig?.whole) + 1), i = await pic(); ok(i > 0, 'there is a picture page');
    await p.evaluate(i => __reader.goTo(i), i); await p.waitForTimeout(700); await ready(p); await p.click('#focus'); await p.waitForTimeout(2600); await p.click('#markup'); const E = await p.evaluate(() => Math.abs(__reader.book.rightPage.pos.array.at(-3))), s = i % 2 ? -1 : 1; await drag(p, await spot(p, s * E * 0.4, 0), await spot(p, s * E * 0.55, 0.2)); ok(await p.evaluate(() => __reader.s.doc.rec.marks[0]?.w === undefined && __reader.s.doc.rec.marks.length === 1), 'drawn with no word to hold on to');
    await p.evaluate(() => __reader.setSize(1.45)); await p.waitForTimeout(900); await ready(p); const j = await pic(); ok(j !== i, `the picture moved from page ${i} to ${j}`); const drawn = i => p.evaluate(async i => { __reader.goTo(i); await new Promise(r => setTimeout(r, 1500)); return !!__reader.app.readyFace(i)?.over; }, i); ok(await drawn(j), 'the line moved with it'); ok(!await drawn(i), 'and left the old page number');
  },
  async 'a page cannot be picked up while the text is being set again'(p, ok) {
    await p.setViewportSize({ width: 1100, height: 700 }); await ready(p); await p.evaluate(() => __reader.goTo(5)); await p.waitForTimeout(700); await ready(p); await p.waitForTimeout(1500); ok(await p.evaluate(() => { const h = __reader.app.hold(1); if (h) h.end(false); return !!h; }), 'a page can normally be picked up'); await p.waitForTimeout(1500); await ready(p);
    await p.evaluate(() => { __reader.setSize(1.45); window.__h = __reader.app.hold(1); }); await p.waitForTimeout(900); await p.evaluate(() => __h?.end(true)); await p.waitForTimeout(1800); await ready(p);
    const s = await p.evaluate(() => ({ n: 2 * __reader.s.spread, shown: __reader.book.rightPage.front.face?.index, held: !!__h })); ok(!s.held && s.shown === s.n, 'counter and page disagree: ' + JSON.stringify(s));
  },
  async 'small screens: the left or right page is remembered, and a found match closes the panel'(p, ok) {
    await p.setViewportSize({ width: 390, height: 844 }); await ready(p); await p.evaluate(() => __reader.goTo(3)); await p.waitForTimeout(700); await ready(p); await p.click('#focus'); await p.waitForTimeout(1500); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400); const side = () => p.evaluate(() => [__reader.s.spread, __reader.app.side].join()), was = await side(); ok(was === '2,1', 'on the right-hand page: ' + was); await p.waitForTimeout(700); await p.reload(); await ready(p); ok(await side() === was, `reopened at ${await side()}, was ${was}`);
    await find(p, 'pitcher'); await p.click('#list .hit'); await p.waitForTimeout(1800); ok(await p.getAttribute('#find', 'aria-pressed') !== 'true', 'Find is no longer pressed'); await p.keyboard.press('Escape'); await p.waitForTimeout(200); ok(await p.isHidden('#side'), 'Escape does not bring the panel back');
  },
  async 'the bottom bar fits every screen width, with long page numbers on one line'(p, ok) {
    await ready(p); for (const width of [320, 360, 390, 412, 480, 520, 521, 600, 860, 861, 1000]) {
      await p.setViewportSize({ width, height: 800 }); await p.waitForTimeout(150);
      const r = await p.evaluate(() => {
        const c = document.getElementById('count'), s = document.getElementById('sub'), was = [c.textContent, s.textContent]; c.textContent = '1234–1235 of 1500+'; s.textContent = 'PDF page 998–999 of 1200';
        const box = e => { const q = document.createRange(); q.selectNodeContents(e); return q.getBoundingClientRect(); }, lines = e => Math.round(box(e).height / parseFloat(getComputedStyle(e).fontSize) / 1.2);
        const all = [...document.querySelectorAll('#hud button')].map(e => e.getBoundingClientRect()), rects = [...all, box(c), box(s)], hit = (a, b) => a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5;
        const out = { lines: [lines(c), lines(s)], off: rects.filter(q => q.left < -.5 || q.right > innerWidth + .5 || q.bottom > innerHeight + .5).length, over: rects.filter((a, i) => rects.some((b, j) => j > i && hit(a, b))).length, small: all.filter(q => q.width < 43.5 || q.height < 43.5).length };
        [c.textContent, s.textContent] = was; return out;
      });
      ok(r.lines.join() === '1,1' && !r.off && !r.over && !r.small, width + ' px: ' + JSON.stringify(r));
    }
  },
  async 'slides are set as headings, lists, whole formulas and captions'(p, ok) {
    await ready(p); await p.setInputFiles('#file', 'test/slides.pdf'); await p.waitForFunction(isDoc, 13); await p.waitForFunction(settled, null, { timeout: 25000 }); await p.evaluate(() => __reader.setTheme('dark')); await p.waitForFunction(() => __reader.s.theme === 'dark'); await ready(p);
    const r = await p.evaluate(async () => {
      const d = __reader.s.doc, all = d.pages.flat(), text = all.map(b => b.text || '').join('\n'), { paintLeaf, frame } = await import('/src/page.js'), li = all.filter(b => b.type === 'li');
      const n = d.set.leaves.findIndex(l => l.items.some(i => i.k === 'fig' && i.fig.math)), out = { title: d.title, heads: d.set.heads.map(h => h.level + ' ' + h.text), text, li: li.map(b => b.text), deep: li.map(b => b.deep || 0), sup: all.some(b => b.runs?.some(q => q.sup > 0 && q.t === '2')), caps: all.filter(b => b.type === 'cap').map(b => b.text), maths: all.filter(b => b.math).length, built: d.pages[5].length, table: d.pages[9].find(b => b.type === 'table')?.rows.map(q => q.map(c => c.text).join('|')), cards: d.pages[10].filter(b => b.text && b.type !== 'h' || b.quiet).map(b => b.text) }; { const { inked } = await import('/src/page.js'), c = await d.src.render(2, 800), k = inked(c, 0, 0, c.width, c.height, 400, 300, true, false).c.getContext('2d').getImageData(200, 280, 1, 1).data; out.orig = k[0]; }
      if (n >= 0) { const c = document.createElement('canvas'), paper = document.createElement('canvas'); c.width = paper.width = 1400; c.height = paper.height = 1948; const q = paper.getContext('2d'); q.fillStyle = '#1a1a1b'; q.fillRect(0, 0, 1400, 1948); const g = c.getContext('2d'); await paintLeaf(g, d.set.leaves[n], { index: n + 1, paper, src: d.src, title: '', theme: 'dark' }); const it = d.set.leaves[n].items.find(i => i.fig?.math), f = frame((n + 1) % 2 === 1), px = g.getImageData(f.x + it.x, f.y + it.y, it.w, it.h).data; let s = 0, top = 0; for (let i = 0; i < px.length; i += 4) { s += px[i]; top = Math.max(top, px[i]); } out.box = [Math.round(s / (px.length / 4)), top]; }
      return out;
    });
    ok(r.title === 'Oceans: The Tides', 'named after its first slide: ' + r.title); ok(!/Physics of the sea/.test(r.text), 'the header on every slide is left out');
    ok(r.heads.filter(h => h === '1 The Moon').length === 1 && r.heads.filter(h => h === '1 The Sun').length === 1, 'sections are chapters, once each: ' + r.heads); ok(r.heads.filter(h => h.endsWith('High water')).length === 1, 'a repeated title is printed once: ' + r.heads);
    ok(!/twice a day.*twice a day/s.test(r.text.split('Neap')[0]) && !/Pull of gravityPull/.test(r.text), 'shadowed words are printed once'); ok(r.li.includes('The sea rises twice a day in most places on the coast') && r.li.includes('It falls again about six hours later'), 'a wrapped point is one point: ' + JSON.stringify(r.li)); ok(r.li.length === 9 && r.deep.includes(1), 'every point is in a list, with its level: ' + JSON.stringify([r.li, r.deep])); ok(!/\*/.test(r.text), 'no stray asterisks');
    ok(r.heads.includes('2 Two kinds of coast'), 'a giant number does not take the title away: ' + r.heads); ok(r.sup, 'E=mc2 has a raised 2'); ok(r.maths === 1 && !/κ|ρ/.test(r.text), 'the formula is one picture'); ok(r.box?.[0] < 80 && r.box?.[1] > 150, 'light ink on the black page, not a white box: ' + r.box); ok(r.caps.includes('Harbour at low water'), 'the label crossing the photo is its caption: ' + r.caps); ok(r.table?.join() === 'Day|High|Low,Monday|4.1 metres|0.9 metres,Tuesday|4.4 metres|0.7 metres', 'a table on its own is set as a table: ' + r.table); ok(r.cards.join('/') === 'Both kinds are found on the same island, a few miles from each other/Rocky shore/Waves break early and leave deep pools behind/Sandy shore/Waves run a long way and leave the sand flat/12 miles/Source: Harbour office, 2026', 'cards are read one at a time: ' + r.cards.join('/')); ok(r.orig < 40, 'a dark slide stays dark in the original view: ' + r.orig);
    ok(r.built === 0, 'a half-built slide gives way to the finished one');
  },
  async 'pictures laid over text or over each other are printed apart, each whole'(p, ok) {
    await ready(p); await p.setInputFiles('#file', 'test/slides.pdf'); await p.waitForFunction(isDoc, 13); await p.waitForFunction(settled, null, { timeout: 25000 }); await ready(p);
    const r = await p.evaluate(async () => {
      const { inked } = await import('/src/page.js'), { doc } = __reader.s, [a, b] = [doc.pages[11], doc.pages[12]], all = l => l.flatMap(q => [q, ...(q.pals || [])]).filter(q => q.type === 'fig'), blue = async (f, x, y) => { const c = await doc.src.render(f.page, 800, f.hide), k = c.width / f.slide, d = c.getContext('2d').getImageData((f.rect.x0 + (f.rect.x1 - f.rect.x0) * x) * k, (f.rect.y0 + (f.rect.y1 - f.rect.y0) * y) * k, 1, 1).data; return d[2] > d[0] + 80; };
      const sum = all(a).filter(f => f.math), pic = all(a).filter(f => !f.math), two = all(b).sort((q, w) => q.rect.x0 - w.rect.x0);
      const tint = async dark => { const f = sum[0], c = await doc.src.render(f.page, 800, f.hide), k = c.width / f.slide, t = inked(c, f.rect.x0 * k, f.rect.y0 * k, (f.rect.x1 - f.rect.x0) * k, (f.rect.y1 - f.rect.y0) * k, 400, 200, dark, true, f).c.getContext('2d').getImageData(0, 0, 400, 200).data; let far = t[8]; for (let i = 0; i < t.length; i += 4) far = dark ? Math.max(far, t[i]) : Math.min(far, t[i]); return [t[8], far]; };
      return { tint: sum[0] && [await tint(true), await tint(false)].flat(), wide: sum[0] && Math.round(sum[0].rect.x0), text: a.map(q => q.text).filter(Boolean), sums: sum.length, pics: pic.map(f => Math.round(f.rect.x1 - f.rect.x0)), clean: sum[0] && !await blue(sum[0], 0.995, 0.5), two: two.map(f => Math.round(f.rect.x1 - f.rect.x0)), whole: two[1] && [await blue(two[0], 0.97, 0.97), await blue(two[1], 0.03, 0.03)] };
    });
    ok(r.text.includes('Waves in deep water move away from the shore much faster than waves in the shallows.'), 'the hidden end of the sentence is printed: ' + JSON.stringify(r.text)); ok(r.text.includes('H = depth of the water') && r.text.includes('v = speed of the wave'), 'each definition on its own line'); ok(r.sums === 1 && r.clean, 'the formula is whole, with no graph over it: ' + r.sums); ok(r.wide < 121, 'from its first letter: ' + r.wide); ok(r.tint?.[0] < 20 && r.tint[1] > 230 && r.tint[2] > 235 && r.tint[3] < 25, 'its grey box is not printed: ' + r.tint);
    ok(r.pics.join() === '480', 'the graph is alone: ' + r.pics); ok(r.two.join() === '360,360', 'two photographs: ' + r.two); ok(String(r.whole) === 'false,true', 'neither covers the other: ' + r.whole);
  },
  async 'dark slides have no white line at their edge'(p, ok) {
    await ready(p); await p.setInputFiles('#file', 'test/slides.pdf'); await p.waitForFunction(isDoc, 13); await p.waitForFunction(settled, null, { timeout: 25000 });
    const r = await p.evaluate(async () => { const out = []; for (const [n, w] of [[2, 777], [2, 1401], [9, 1400]]) { const c = await __reader.s.doc.src.render(n, w), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, v = (x, y) => d[(y * c.width + x) * 4]; let top = 0; for (let y = 0; y < c.height; y++) top = Math.max(top, v(0, y), v(c.width - 1, y)); for (let x = 0; x < c.width; x++) top = Math.max(top, v(x, 0), v(x, c.height - 1)); out.push([n, w, top]); } return out; }); ok(r.every(q => q[2] < 70), 'brightest point on the edge: ' + JSON.stringify(r));
  },
  async 'a picture opens large, leads to its slide, and closes back on the same page'(p, ok) {
    await p.setViewportSize({ width: 1300, height: 800 }); await ready(p); await p.setInputFiles('#file', 'test/slides.pdf'); await p.waitForFunction(isDoc, 13); await p.waitForFunction(settled, null, { timeout: 25000 });
    const i = await p.evaluate(() => __reader.s.leaves.findIndex(l => l.items.some(t => t.k === 'fig' && !t.fig.math)) + 1); await p.evaluate(i => __reader.goTo(i), i); await p.waitForTimeout(900); await ready(p); await p.click('#focus'); await p.waitForTimeout(2600); const was = await at(p);
    const on = await p.evaluate(async i => { const { frame } = await import('/src/page.js'), f = frame(i % 2 === 1), t = __reader.s.leaves[i - 1].items.find(t => t.k === 'fig' && !t.fig.math); return [f.x + t.x + t.w / 2, f.y + t.y + t.h / 2, t.w / t.h]; }, i), spotOn = (i, x, y) => p.evaluate(([i, x, y]) => { const { stage, book } = __reader, m = i % 2 ? book.leftPage : book.rightPage, pos = m.pos.array, N = pos.length / 3, W = Math.abs(pos[(N - 1) * 3]), v = book.group.position.clone().set((i % 2 ? x / 1400 - 1 : x / 1400) * W, book.root, (y / 1948 - 0.5) * pos[(N - 1) * 3 + 2] * 2).project(stage.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [i, x, y]);
    const look = () => p.evaluate(() => __reader.app.look.state), drawn = () => p.waitForFunction(() => __reader.app.look.state?.w > 0 && !document.querySelector('#viewarea.busy')); await p.mouse.click(...await spotOn(i, on[0], on[1])); await drawn();
    const pic = await p.evaluate(() => { const c = document.querySelector('#viewarea canvas'), b = c.getBoundingClientRect(); return { r: b.width / b.height, h: b.height, title: document.getElementById('viewtitle').textContent, in: b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight }; }); ok(pic.title === 'Picture from slide 4' && Math.abs(pic.r - on[2]) < 0.05 && pic.h > 500 && pic.in, 'the picture alone, as large as fits: ' + JSON.stringify(pic));
    await p.click('#viewswap'); await drawn(); ok((await look()).page === 4 && !(await look()).picture, 'its slide'); await p.keyboard.press('ArrowRight'); await drawn(); ok((await look()).page === 5, 'the next slide'); await p.click('#zoomin'); ok((await look()).z > 1.5, 'zoomed in'); await p.keyboard.press('Escape'); await p.waitForTimeout(300); ok(await p.isHidden('#viewer') && await at(p) === was, 'closed, on the same page');
    await p.click('[data-mode=original]'); await p.waitForTimeout(1200); await ready(p); ok(await p.evaluate(() => { const s = __reader.s; return [2 * s.spread - 1, 2 * s.spread].includes(4); }), 'Original shows slide 4'); await p.mouse.click(...await spotOn(4, 500, 974)); await drawn(); ok((await look()).page === 4, 'a click on the slide enlarges it'); await p.keyboard.press('Escape'); await p.click('[data-mode=book]'); await p.waitForTimeout(1200); await ready(p); ok(await at(p) === was, `back at spread ${was}, got ${await at(p)}`);
  },
  async 'notes stay with their words, can be undone, and come out under the right headings'(p, ok) {
    await p.setViewportSize({ width: 1300, height: 800 }); await p.context().grantPermissions(['clipboard-read', 'clipboard-write']); await ready(p); await p.setInputFiles('#file', 'test/slides.pdf'); await p.waitForFunction(isDoc, 13); await p.waitForFunction(settled, null, { timeout: 25000 });
    const i = await p.evaluate(() => __reader.s.leaves.findIndex((l, i) => __reader.hands.wordsAt(i + 1).some(w => w.t === 'Smallest')) + 1); await p.evaluate(i => __reader.goTo(i), i); await p.waitForTimeout(900); await ready(p); await p.click('#focus'); await p.waitForTimeout(2600);
    const n = await p.evaluate(i => __reader.hands.wordsAt(i).findIndex(w => w.t === 'Smallest'), i); await drag(p, await wordAt(p, i, n), await wordAt(p, i, n + 1)); await p.click('#note'); await p.keyboard.type('ArrowRight n c v: neaps are weak'); await p.waitForTimeout(700);
    const marks = () => p.evaluate(() => __reader.s.doc.rec.marks); ok((await marks()).length === 1 && (await marks())[0].say === 'Smallest range' && (await marks())[0].note === 'ArrowRight n c v: neaps are weak', 'typed into the note, not taken as shortcuts: ' + JSON.stringify(await marks()));
    await p.locator('.ribbon button').last().click(); await p.keyboard.type('Ask about this'); await p.waitForTimeout(700); ok(await p.evaluate(i => !!__reader.app.readyFace(i).over, i), 'a sign on the page');
    await p.click('#copynotes'); await p.waitForTimeout(300); const text = await p.evaluate(() => navigator.clipboard.readText()), [file] = await Promise.all([p.waitForEvent('download'), p.click('#savenotes')]), { readFileSync } = await import('node:fs'), saved = readFileSync(await file.path(), 'utf8').replace(/^\ufeff/, '');
    ok(/The Sun: Neap tides\s+“Smallest range” \(slide 7\)\s+ArrowRight n c v: neaps are weak/.test(text), 'under its heading, with its slide: ' + text); ok(text.includes('Ask about this (slide'), 'the page note too: ' + text); ok(saved.replace(/\s+/g, ' ') === text.replace(/\s+/g, ' ') && file.suggestedFilename() === 'Oceans The Tides, notes.txt', 'the file says the same: ' + file.suggestedFilename());
    await p.locator('.noted', { hasText: 'Smallest' }).locator('button', { hasText: 'Remove' }).click(); ok((await marks()).length === 1, 'removed'); await p.click('#notice button'); ok((await marks()).some(m => m.note?.includes('neaps')), 'and brought back');
    await p.evaluate(() => __reader.setSize(1.45)); await p.waitForTimeout(1500); await ready(p); await p.waitForTimeout(700); await p.reload(); await ready(p); ok((await marks()).length === 2, 'both there after a reload'); await p.click('#notes'); ok(await p.locator('#list textarea').count() === 2, 'and in the list');
  },
  async 'words and note signs by the outer edge answer to the mouse while the edge is lifted'(p, ok) {
    await p.setViewportSize({ width: 1300, height: 800 }); await ready(p); await p.evaluate(() => __reader.goTo(5)); await p.waitForTimeout(700); await ready(p); await p.click('#focus'); await p.waitForTimeout(2600); const was = await at(p);
    const [i, n, t] = await p.evaluate(() => { const i = 2 * __reader.s.spread - 1, w = __reader.hands.wordsAt(i), n = w.findIndex((q, k) => q.x < 160 && q.t.length > 2 && w[k + 1]?.y === q.y); return [i, n, w[n].t + ' ' + w[n + 1].t]; });
    const a = await wordAt(p, i, n), z = await wordAt(p, i, n + 1); await p.mouse.move(a[0] - 3, a[1]); await p.waitForTimeout(700); ok(await p.evaluate(() => __reader.book.flights.some(f => f.peek)), 'the edge is lifted'); await drag(p, a, z); ok(await p.isVisible('#mark'), 'words chosen'); if (await p.isVisible('#mark')) await p.click('#note'); await p.keyboard.type('By the edge'); await p.waitForTimeout(600);
    ok(await p.evaluate(() => __reader.s.doc.rec.marks[0]?.say) === t, 'the words under the mouse: ' + t); await p.click('#close'); await p.waitForTimeout(1500); await ready(p);
    const y = await p.evaluate(([i, n]) => { const w = __reader.hands.wordsAt(i)[n]; return w.y + w.h / 2; }, [i, n]), s = await p.evaluate(y => { const { stage, book } = __reader, pos = book.leftPage.pos.array, N = pos.length / 3, W = Math.abs(pos[(N - 1) * 3]), v = book.group.position.clone().set((62 / 1400 - 1) * W, book.root, (y / 1948 - 0.5) * pos[(N - 1) * 3 + 2] * 2).project(stage.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, y);
    await p.mouse.move(s[0] + 2, s[1]); await p.waitForTimeout(700); await p.mouse.click(...s); await p.waitForTimeout(1200); ok(await p.isVisible('#list textarea') && await at(p) === was, 'the sign opens its note and the page stays');
  },
  async 'the space bar opens the Paper menu instead of turning the page'(p, ok) {
    await ready(p); await p.focus('#type summary'); await p.keyboard.press('Space'); await p.waitForTimeout(1200); ok(await at(p) === 0, 'page stayed'); ok(await p.evaluate(() => document.getElementById('type').open), 'menu open');
  },
};
let bad = 0; const todo = Object.entries(tests).filter(([n]) => !only || only.split('|').some(o => n.includes(o))), t0 = Date.now();
async function run([name, f]) {
  const p = await (await b.newContext({ viewport: { width: 700, height: 440 }, colorScheme: 'light' })).newPage(), errs = [], fails = [], t = Date.now();
  p.setDefaultTimeout(30000); p.on('console', m => ['error', 'warning'].includes(m.type()) && errs.push(m.text().slice(0, 200))); p.on('pageerror', e => errs.push(String(e)));
  try { await p.goto(url); await f(p, (v, m) => v || fails.push(m)); } catch (e) { fails.push(String(e.message).split('\n')[0]); }
  if (errs.length) fails.push('console: ' + errs.join(' | ')); if (fails.length) bad++; console.log(fails.length ? 'FAIL' : 'pass', name, `(${((Date.now() - t) / 1000).toFixed(0)}s)`, fails.length ? '-> ' + fails.join('; ') : ''); await p.context().close();
}
// Two at a time: more 3D scenes than that starve an integrated GPU.
await Promise.all([0, 1].map(async () => { while (todo.length) await run(todo.shift()); }));
await b.close(); console.log(`${bad ? bad + ' failed' : 'all passed'} in ${((Date.now() - t0) / 1000).toFixed(0)}s`); process.exit(bad ? 1 : 0);
