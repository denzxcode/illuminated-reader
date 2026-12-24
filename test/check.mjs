// node test/check.mjs  (needs `npm run dev -- --port 5199` running)
// End-to-end checks in headless Edge. Scenarios run side by side in separate pages.
import { chromium } from 'playwright-core';
const url = process.env.URL || 'http://localhost:5199/', only = process.argv[2];
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const settled = () => window.__reader?.s && !__reader.s.copying && __reader.s.spread >= 0 && !__reader.book.busy && __reader.s.pending === 0;
const slow = () => { window.__lag = 450; const s = __reader.s.doc.src, f = s.blocks.bind(s); s.blocks = async n => { await new Promise(r => setTimeout(r, window.__lag)); return f(n); }; };
const isDoc = n => window.__reader?.s?.doc.src.numPages === n;
const tests = {
  async 'keys pressed while a book is loading do not hang it'(p, ok) {
    await p.waitForFunction(() => window.__reader); for (let i = 0; i < 12; i++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(120); }
    await p.waitForFunction(settled, null, { timeout: 15000 }); ok(await p.evaluate(() => __reader.s.leaves.length >= 8), 'whole sample copied');
    await p.evaluate(() => { const old = __reader.s.doc, t = setInterval(() => { if (__reader.s.doc !== old) { __reader.go(1); if (++n > 20) clearInterval(t); } }, 5); let n = 0; }); // press the instant the new book exists
    await p.setInputFiles('#file', 'test/layouts.pdf');
    await p.waitForFunction(isDoc, 20, { timeout: 15000 }); await p.waitForFunction(settled, null, { timeout: 25000 });
  },
  async 'opening a second PDF during the first ends on the second'(p, ok) {
    await p.waitForFunction(settled); await p.setInputFiles('#file', 'test/layouts.pdf'); await p.waitForTimeout(250); await p.setInputFiles('#file', 'public/sample.pdf');
    await p.waitForTimeout(3000); await p.waitForFunction(settled, null, { timeout: 25000 }); ok(await p.evaluate(isDoc, 8), 'second file is showing'); ok(await p.evaluate(() => __reader.s.spread === 0), 'opened at its title page');
  },
  async 'turning a phone mid-copy does not block page turns'(p, ok) {
    await p.waitForFunction(settled); await p.setInputFiles('#file', 'test/layouts.pdf'); await p.waitForFunction(isDoc, 20); await p.evaluate(slow); await p.waitForFunction(() => __reader.s.spread === 0 && !__reader.book.busy);
    await p.setViewportSize({ width: 420, height: 860 }); await p.waitForTimeout(700); const copying = await p.evaluate(() => __reader.s.copying); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(1500);
    ok(copying, 'still copying'); ok(await p.evaluate(() => __reader.s.spread === 1), 'page turned while copying');
  },
  async 'switching view mid-copy keeps your place'(p, ok) {
    await p.waitForFunction(settled); await p.setInputFiles('#file', 'test/layouts.pdf'); await p.waitForFunction(isDoc, 20); await p.evaluate(slow); await p.evaluate(() => { window.__lag = 6000; }); await p.waitForFunction(() => __reader.s.spread === 0 && !__reader.book.busy);
    await p.click('[data-mode=original]'); await p.waitForTimeout(400); for (let i = 0; i < 6; i++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(350); }
    await p.waitForFunction(() => __reader.s.pending === 0 && !__reader.book.busy); const at = await p.evaluate(() => __reader.s.spread); ok(await p.evaluate(() => __reader.s.copying), 'still copying'); await p.click('[data-mode=illuminated]'); await p.waitForTimeout(700);
    const s = await p.evaluate(() => ({ m: __reader.s.mode, s: __reader.s.spread })); ok(s.m === 'original' && s.s === at, `stayed at spread ${at}, got ${s.m} ${s.s}`);
    await p.evaluate(() => { window.__lag = 0; }); await p.waitForFunction(() => !__reader.s.copying, null, { timeout: 20000 }); await p.click('[data-mode=illuminated]'); await p.waitForTimeout(900); ok(await p.evaluate(() => { const q = __reader.s, l = q.leaves[2 * q.spread - 2]; return q.mode === 'illuminated' && Math.abs(l.page - 11) <= 2; }), 'lands on the same PDF page once copied');
  },
  async 'every leaf of both books paints inside its frame'(p, ok) {
    await p.waitForFunction(settled); await p.setInputFiles('#file', 'test/layouts.pdf'); await p.waitForFunction(isDoc, 20); await p.waitForFunction(settled, null, { timeout: 25000 });
    ok(await p.evaluate(() => __reader.s.leaves.every(l => l.items.every(i => i.y >= 0 && i.y + (i.lh || i.h || 0) <= 1540 && (i.k !== 'line' || i.l.x + i.l.nat <= 1006 || i.l.nat <= i.l.W * 1.06)))), 'no line leaves the text frame');
    ok(await p.evaluate(async () => { for (let i = 0; i < __reader.s.total; i++) { const f = await __reader.face(i), g = f.map.image.getContext('2d'), d = g.getImageData(100, 100, 1200, 1740).data; let dark = 0; for (let k = 0; k < d.length; k += 16) if (d[k] < 110 && d[k + 2] < 110) dark++; if (dark < 300) return false; } return true; }), 'no blank leaves');
  },
  async 'the desk is lit on a phone as well as on a laptop'(p, ok) {
    for (const [width, height] of [[390, 844], [1280, 760]]) {
      await p.setViewportSize({ width, height }); await p.waitForFunction(settled); await p.waitForTimeout(2500); const png = (await p.screenshot()).toString('base64');
      const lum = await p.evaluate(async d => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 64, 64); const q = g.getImageData(0, 0, 64, 56).data; let t = 0; for (let k = 0; k < q.length; k += 4) t += q[k]; return t / (q.length / 4); }, png); ok(lum > 45, `${width}px wide: brightness ${lum.toFixed(0)}`);
    }
  },
  async 'broken files explain themselves and leave the book alone'(p, ok) {
    await p.waitForFunction(settled); await p.setInputFiles('#file', { name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('nope') }); await p.waitForTimeout(900);
    ok((await p.textContent('#notice')).includes('could not be read'), 'message shown'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(1900); ok(await p.evaluate(() => __reader.s.spread === 1), 'old book still turns');
  },
};
let bad = 0; const todo = Object.entries(tests).filter(([n]) => !only || n.includes(only));
async function run([name, f]) {
  const p = await (await b.newContext({ viewport: { width: 700, height: 440 } })).newPage(), errs = [], fails = [];
  p.setDefaultTimeout(30000); p.on('console', m => ['error', 'warning'].includes(m.type()) && errs.push(m.text().slice(0, 200))); p.on('pageerror', e => errs.push(String(e)));
  try { await p.goto(url); await f(p, (v, m) => v || fails.push(m)); } catch (e) { fails.push(String(e.message).split('\n')[0]); }
  if (errs.length) fails.push('console: ' + errs.join(' | ')); if (fails.length) bad++; console.log(fails.length ? 'FAIL' : 'pass', name, fails.length ? '-> ' + fails.join('; ') : ''); await p.close();
}
// Two at a time: more 3D scenes than that starve an integrated GPU.
await Promise.all([0, 1].map(async () => { while (todo.length) await run(todo.shift()); }));
await b.close(); process.exit(bad ? 1 : 0);
