// Arthur Rackham's drawings, cleaned to pure ink (see scripts/make-art.mjs), and
// the choice of which one suits a chapter.
export const ART = {
  crow: { w: 1300, h: 1873, sky: [0.05, 0.285, 0.73, 0.57], words: ['crow', 'fox', 'raven', 'evening', 'dusk', 'village', 'hill', 'beginning'] },
  trees: { w: 1300, h: 944, words: ['tree', 'wood', 'forest', 'winter', 'park', 'plane', 'cold'] },
  bear: { w: 1300, h: 1563, words: ['bear', 'fox', 'stranger', 'meeting'] },
  heron: { w: 1000, h: 578, size: 0.62, words: ['heron', 'stork', 'crane', 'frog', 'king', 'pond', 'lake', 'water'] },
  oak: { w: 1300, h: 1692, words: ['oak', 'reed', 'storm', 'wind', 'marsh', 'river', 'root'] },
  lions: { w: 1200, h: 641, words: ['lion', 'fox', 'friend', 'summer'] },
  owl: { w: 1300, h: 1683, words: ['owl', 'bird', 'wise', 'wisdom', 'council', 'crowd', 'feather'] },
  bird: { w: 745, h: 494, size: 0.56, words: ['crow', 'pitcher', 'raven', 'bird', 'black', 'death'] },
  path: { w: 1300, h: 1661, words: ['path', 'road', 'travel', 'journey', 'walk', 'way', 'lost', 'wood', 'home'] },
  vine: { w: 1200, h: 377, words: ['grape', 'vine', 'wine', 'garden', 'harvest', 'fruit'] },
  stag: { w: 469, h: 670, size: 0.36, words: ['stag', 'deer', 'hart', 'hunt', 'antler'] },
  wolf: { w: 564, h: 314, size: 0.46, words: ['wolf', 'wolves', 'dog', 'night', 'hunger'] },
  fox: { w: 497, h: 631, size: 0.36, words: ['fox', 'clever', 'trick'] },
};
for (const a of Object.values(ART)) a.tall = a.h > a.w * 1.1 && !a.size;
const RARE = {}; for (const a of Object.values(ART)) for (const w of a.words) RARE[w] = 1 / (1 / (RARE[w] || Infinity) + 1); // a word that fits one drawing says more than one that fits four
const CHAPTER = ['crow', 'trees', 'bear', 'heron', 'oak', 'lions', 'owl', 'vine', 'path', 'bird'], TAIL = ['fox', 'stag', 'bird', 'wolf', 'heron'];
const least = (names, used) => names.reduce((a, b) => (used[b] || 0) < (used[a] || 0) ? b : a);
// The drawing whose subject the heading mentions, or else the next in turn.
export function choose(text, used) {
  const t = text.toLowerCase().match(/\p{L}+/gu) || [], score = n => ART[n].words.reduce((a, w) => a + (t.some(q => q === w || q === w + 's' || q === w + 'es') ? RARE[w] : 0), 0), all = Object.keys(ART), top = Math.max(...all.map(score));
  const n = least(top ? all.filter(n => score(n) === top) : CHAPTER, used); used[n] = (used[n] || 0) + 1; return n;
}
export function tail(used, not) { const n = least(TAIL.filter(n => n !== not), used); used[n] = (used[n] || 0) + 1; return n; }

// The shape stamped on the cover: a simple one, since foil cannot hold fine lines.
export const coverArt = t => { const q = t.toLowerCase(), all = ['bird', 'stag', 'fox', 'heron', 'wolf'], hit = all.find(n => ART[n].words.some(w => new RegExp(`\\b${w}`).test(q))); let h = 5; for (const c of t) h = (h * 31 + c.codePointAt(0)) >>> 0; return hit || all[h % all.length]; };

let load = async file => createImageBitmap(await (await fetch(new URL(`art/${file}.webp`, document.baseURI))).blob());
export const loader = f => { load = f; };
// Every drawing is kept twice: black lines on white, multiplied onto white
// paper, and pale lines on nothing for black paper.
const kept = new Map();
export function picture(name, dark) {
  const file = name + (dark ? '-dark' : ''), p = kept.get(file) || load(file); kept.delete(file); kept.set(file, p); p.catch(() => kept.delete(file)); if (kept.size > 8) kept.delete(kept.keys().next().value); return p;
}
export function printArt(g, im, x, y, w, h, dark, strength = dark ? 1 : 0.89) { g.save(); g.globalCompositeOperation = dark ? 'source-over' : 'multiply'; g.globalAlpha = strength; g.imageSmoothingQuality = 'high'; g.drawImage(im, x, y, w, h); g.restore(); }
// Draws one to fill a width; `clear` softens the lines behind a title.
export async function drawArt(g, name, x, y, w, dark, clear) {
  let im = await picture(name, dark); const h = w * im.height / im.width;
  if (clear) { const o = document.createElement('canvas'); o.width = im.width; o.height = im.height; const q = o.getContext('2d'); q.drawImage(im, 0, 0); const k = im.width / w, [a, b, W, H] = clear, c = '255,255,255'; if (dark) q.globalCompositeOperation = 'destination-out'; q.translate((a + W / 2) * k, (b + H / 2) * k); q.scale(W * k / 2, H * k / 2); const f = q.createRadialGradient(0, 0, 0.55, 0, 0, 1.25); f.addColorStop(0, `rgba(${c},.96)`); f.addColorStop(1, `rgba(${c},0)`); q.fillStyle = f; q.fillRect(-1.25, -1.25, 2.5, 2.5); im = o; }
  printArt(g, im, x, y, w, h, dark);
}
// A small drawing as pure green, which is how foil is marked on a cover's die.
export async function foil(name) {
  const im = await picture(name, false), c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const q = g.getImageData(0, 0, c.width, c.height), d = q.data;
  for (let i = 0; i < d.length; i += 4) { d[i + 3] = 255 - d[i]; d[i] = d[i + 2] = 0; d[i + 1] = 255; } g.putImageData(q, 0, 0); return c;
}
export function rng(seed) { let s = seed * 7919 + 13; return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
