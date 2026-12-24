import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 860 } });
await p.goto('http://localhost:5199/'); await p.waitForFunction(() => window.__reader?.s?.spread >= 0 && !__reader.s.copying, null, { timeout: 60000 }); await p.waitForTimeout(3500);
console.log(JSON.stringify(await p.evaluate(async () => {
  const { stage, book } = __reader, r = stage.renderer, gl = r.getContext(); r.setAnimationLoop(null); stage.dpr = 1; stage.resize(); const out = {};
  const px = new Uint8Array(4), run = (f, n = 25) => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t = performance.now(); for (let i = 0; i < n; i++) { f(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return +((performance.now() - t) / n).toFixed(1); };
  run(() => stage.render()); out.cpuBook = run(() => book.update(0.016)); out.render = run(() => stage.render());
  r.shadowMap.autoUpdate = false; out.noShadowPass = run(() => stage.render()); r.shadowMap.autoUpdate = true;
  stage.setFocus(true); for (let i = 0; i < 300; i++) stage.update(0.03, 1); out.focusRender = run(() => stage.render()); 
  stage.render(); Object.assign(stage.glass, { on: true, x: 900, y: 300 }); stage.render(); out.withGlass = run(() => stage.render()); stage.glass.on = false;
  out.info = { calls: r.info.render.calls, tris: r.info.render.triangles, tex: r.info.memory.textures };
  return out; }))); await b.close();
