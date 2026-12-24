// Turns scans of Arthur Rackham's printed drawings into clean ink masks.
// The scans come from two out-of-copyright books at the Internet Archive:
//   a = Æsop's Fables, 1912            archive.org/details/aesopsfables00aeso
//   p = Peter Pan in Kensington Gardens, 1912   archive.org/details/peterpaninkensin00barr2
// Usage: node scripts/make-art.mjs <folder with a45.jpg, p20.jpg, ...> [preview.png]
import { createCanvas, loadImage } from '@napi-rs/canvas'; import { writeFileSync, mkdirSync } from 'node:fs';
const ART = { // name: [scan, left, top, right, bottom (fractions of the page), width to save, largest speck of dust to remove from a silhouette]
  crow: ['a45', .025, .07, .835, .905, 1300], bear: ['a137', .055, .04, .885, .762, 1300], oak: ['a83', .035, .05, .92, .872, 1300], owl: ['a101', .008, .06, .885, .872, 1300], path: ['p46', .06, .08, .87, .742, 1300],
  trees: ['p20', .07, .075, .90, .447, 1300], lions: ['a130', .13, .015, .92, .315, 1200], vine: ['a39', .05, .13, .84, .305, 1200], heron: ['a116', .24, .605, .85, .855, 1000], bird: ['p85', .34, .055, .80, .245, 800],
  fox: ['a39', .045, .60, .31, .84, 500], stag: ['a159', .33, .46, .58, .71, 500, 70], wolf: ['a159', .575, .025, .87, .152, 600],
};
const [, , dir, preview] = process.argv, pages = {}; mkdirSync('public/art', { recursive: true });
const step = (x, a, b) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
async function page(id) { // ink strength 0-1 over the whole scan, with the old paper's colour and shading divided out
  if (pages[id]) return pages[id]; const im = await loadImage(`${dir}/${id}.jpg`), w = im.width, h = im.height, c = createCanvas(w, h), g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h); for (let i = 0; i < L.length; i++) L[i] = d[i * 4] * .3 + d[i * 4 + 1] * .55 + d[i * 4 + 2] * .15;
  const T = 90, pts = []; for (let y = 0; y + T <= h; y += T) for (let x = 0; x + T <= w; x += T) { const v = []; for (let j = 4; j < T; j += 6) for (let i = 4; i < T; i += 6) v.push(L[(y + j) * w + x + i]); v.sort((a, b) => a - b); pts.push([(x + T / 2) / w, (y + T / 2) / h, v[v.length * .9 | 0]]); }
  const mid = pts.map(p => p[2]).sort((a, b) => a - b)[pts.length * .6 | 0], ok = pts.filter(p => p[2] > mid - 22), B = p => [1, p[0], p[1], p[0] * p[0], p[1] * p[1], p[0] * p[1]], A = Array.from({ length: 6 }, () => Array(7).fill(0)); for (const p of ok) { const b = B(p); for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) A[i][j] += b[i] * b[j]; A[i][6] += b[i] * p[2]; } }
  for (let i = 0; i < 6; i++) { const q = A[i][i]; for (let j = i; j < 7; j++) A[i][j] /= q; for (let k = 0; k < 6; k++) if (k !== i) { const f = A[k][i]; for (let j = i; j < 7; j++) A[k][j] -= f * A[i][j]; } }
  const s = A.map(r => r[6]), o = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const b = B([x / w, y / h]), bg = b.reduce((t, q, i) => t + q * s[i], 0); o[y * w + x] = step((bg - L[y * w + x]) / bg, .17, .60); } return pages[id] = { o, w, h };
}
function clean(a, w, h, least) { // removes specks: blobs of ink smaller than a pen could make
  const seen = new Uint8Array(w * h), st = []; for (let i = 0; i < a.length; i++) { if (seen[i] || a[i] < .12) continue; const blob = [i]; seen[i] = 1; st.push(i); let sum = 0; while (st.length) { const p = st.pop(), x = p % w, y = p / w | 0; sum += a[p]; for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) { const X = x + k, Y = y + j, q = Y * w + X; if (X < 0 || Y < 0 || X >= w || Y >= h || seen[q] || a[q] < .12) continue; seen[q] = 1; blob.push(q); st.push(q); } } if (sum < least) for (const p of blob) a[p] = 0; } for (let i = 0; i < a.length; i++) if (a[i] < .12 && !seen[i]) a[i] = 0;
}
// How far each point is from the nearest point that passes, in pixels.
function distance(w, h, near) {
  const D = new Float32Array(w * h).fill(1e4), r2 = Math.SQRT2; for (let i = 0; i < D.length; i++) if (near(i)) D[i] = 0;
  for (let y = 1; y < h; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) D[i] = Math.min(D[i], D[i - 1] + 1, D[i - w] + 1, D[i - w - 1] + r2, D[i - w + 1] + r2);
  for (let y = h - 2; y >= 0; y--) for (let x = w - 2, i = y * w + x; x > 0; x--, i--) D[i] = Math.min(D[i], D[i + 1] + 1, D[i + w] + 1, D[i + w + 1] + r2, D[i + w - 1] + r2); return D;
}
// For black paper. Lines simply turn pale, but a crow or a bear has to stay
// black, so solid shapes are printed blacker than the paper, with a pale edge.
function scratched(a, w, h) {
  const R = Math.min(9, Math.max(3.2, w / 145)), E = Math.max(3.3, R / 2), deep = distance(w, h, i => a[i] < 128), body = Float32Array.from(deep, d => d > R && d < 1e4 ? 1 : 0); clean(body, w, h, 7 * R * R); const core = distance(w, h, i => body[i]); // thick branches and blots are not bodies
  return Array.from(a, (v, i) => { const k = Math.min(1, Math.max(0, R + E - core[i])), pale = (v * (1 - k) + (255 - v) * k) / 255, solid = k * v / 255 * 0.86; return [pale, solid]; });
}
const shown = []; for (const [name, [id, x0, y0, x1, y1, W, dust]] of Object.entries(ART)) {
  const p = await page(id), X = x0 * p.w | 0, Y = y0 * p.h | 0, w = (x1 - x0) * p.w | 0, h = (y1 - y0) * p.h | 0, a = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = p.o[(Y + y) * p.w + X + x]; clean(a, w, h, dust || 16); if (dust) { const flip = () => { for (let i = 0; i < a.length; i++) a[i] = 1 - a[i]; }; flip(); clean(a, w, h, dust); flip(); }
  let l = w, t = h, r = 0, b = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x] > .3) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); } l = Math.max(0, l - 6); t = Math.max(0, t - 6); r = Math.min(w, r + 7); b = Math.min(h, b + 7);
  const c = createCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h); for (let i = 0; i < a.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255 - a[i] * 255; im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0);
  const k = Math.min(1, W / (r - l)), o = createCanvas(Math.round((r - l) * k), Math.round((b - t) * k)), q = o.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(c, l, t, r - l, b - t, 0, 0, o.width, o.height); const buf = await o.encode('webp', 60); writeFileSync(`public/art/${name}.webp`, buf); shown.push([name, o]);
  const D = q.getImageData(0, 0, o.width, o.height), ink = new Uint8Array(o.width * o.height); for (let i = 0; i < ink.length; i++) ink[i] = 255 - D.data[i * 4]; scratched(ink, o.width, o.height).forEach(([p, b], i) => { const all = Math.min(1, p + b), t = all ? p / all : 1; for (const [q, c] of [[0, 228], [1, 226], [2, 220]]) D.data[i * 4 + q] = 5 + (c - 5) * t; D.data[i * 4 + 3] = all * 255; });
  const n = createCanvas(o.width, o.height); n.getContext('2d').putImageData(D, 0, 0); writeFileSync(`public/art/${name}-dark.webp`, await n.encode('webp', 60)); console.log(name, o.width + 'x' + o.height, (buf.length / 1024 | 0) + ' KB');
}
if (preview) { const c = createCanvas(2800, 1500), g = c.getContext('2d'); g.fillStyle = '#eceae6'; g.fillRect(0, 0, 2800, 1500); g.globalCompositeOperation = 'multiply'; shown.forEach(([n, o], i) => { const k = Math.min(385 / o.width, 730 / o.height), x = (i % 7) * 400 + 8, y = (i / 7 | 0) * 750 + 8; g.imageSmoothingQuality = 'high'; g.drawImage(o, x, y, o.width * k, o.height * k); }); writeFileSync(preview, c.toBuffer('image/png')); }
