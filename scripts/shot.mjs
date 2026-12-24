// Dev helper: node scripts/shot.mjs <outPrefix> <w> <h> "<js steps separated by ;;>" [url]
// Steps: ready: (sample open and still) | wait:ms | until:js | move:x,y | down: | up: | shot:name | eval:js | key:Name | click:css | upload:path
import { chromium } from 'playwright-core';
const [, , pre, w, h, steps, url = 'http://localhost:5199/'] = process.argv;
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } }); const logs = [];
p.on('console', m => { if (['error', 'warning'].includes(m.type())) logs.push(m.type() + ': ' + m.text().slice(0, 600)); }); p.on('pageerror', e => logs.push('PAGEERROR ' + e.stack.slice(0, 600)));
await p.goto(url);
for (const s of steps.split(';;')) { const i = s.indexOf(':'), k = s.slice(0, i).trim(), v = s.slice(i + 1);
  if (k === 'wait') await p.waitForTimeout(+v); if (k === 'until') await p.waitForFunction(v, null, { timeout: 40000 }); if (k === 'ready') await p.waitForFunction(() => window.__reader?.s && !__reader.s.copying && __reader.s.spread >= 0 && !__reader.book.busy && !__reader.s.pending, null, { timeout: 60000 });
  if (k === 'move') { const [x, y] = v.split(',').map(Number); await p.mouse.move(x, y, { steps: 12 }); } if (k === 'down') await p.mouse.down(); if (k === 'up') await p.mouse.up(); if (k === 'shot') await p.screenshot({ path: `${pre}${v}.png` }); if (k === 'key') await p.keyboard.press(v); if (k === 'click') await p.click(v); if (k === 'upload') await p.setInputFiles('#file', v);
  if (k === 'eval') console.log(JSON.stringify(await p.evaluate(v))); }
console.log(logs.length ? logs.join('\n') : 'no console errors'); await b.close();
