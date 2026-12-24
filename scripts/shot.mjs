// Dev helper: node scripts/shot.mjs <outPrefix> <w> <h> "<js steps separated by ;;>" [url]
// Steps: wait:ms | shot:name | eval:js | key:Name | click:css | upload:path
import { chromium } from 'playwright-core';
const [, , pre, w, h, steps, url = 'http://localhost:5199/'] = process.argv;
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } }); const logs = [];
p.on('console', m => { if (['error', 'warning'].includes(m.type())) logs.push(m.type() + ': ' + m.text().slice(0, 600)); }); p.on('pageerror', e => logs.push('PAGEERROR ' + e.stack.slice(0, 600)));
await p.goto(url);
for (const s of steps.split(';;')) { const i = s.indexOf(':'), k = s.slice(0, i).trim(), v = s.slice(i + 1);
  if (k === 'wait') await p.waitForTimeout(+v); if (k === 'shot') await p.screenshot({ path: `${pre}${v}.png` }); if (k === 'key') await p.keyboard.press(v); if (k === 'click') await p.click(v); if (k === 'upload') await p.setInputFiles('#file', v);
  if (k === 'eval') console.log(JSON.stringify(await p.evaluate(v))); }
console.log(logs.length ? logs.join('\n') : 'no console errors'); await b.close();
