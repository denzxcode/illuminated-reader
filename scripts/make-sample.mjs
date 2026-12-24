// Writes public/sample.pdf: an original little "scriptorium manual" with pictures,
// a vector diagram and a table, so the built-in book exercises the real PDF pipeline.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';

let seed = 7; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const INK = '#2b1a10';
function plate(w, h, draw) {
  const c = createCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.strokeStyle = g.fillStyle = INK; g.lineCap = g.lineJoin = 'round';
  draw(g, w, h); return c.toBuffer('image/png');
}
// Woodcut shading: wobbling strokes clipped to a shape.
function hatch(g, path, ang, gap, lw = 2.2) {
  g.save(); path(); g.clip(); g.lineWidth = lw; g.translate(700, 500); g.rotate(ang);
  for (let y = -1100; y < 1100; y += gap) { g.beginPath(); for (let x = -1100; x <= 1100; x += 24) g.lineTo(x, y + Math.sin(x * .02 + y) * 1.4 + R() * 1.4); g.stroke(); }
  g.restore();
}
const poly = (g, p) => () => { g.beginPath(); p.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); };

const castle = plate(1400, 900, (g, w, h) => {
  // night sky: rays about a moon
  const mx = 1080, my = 210;
  g.lineWidth = 2.4;
  for (let y = 34; y < 560; y += 13) { g.beginPath(); let pen = false; for (let x = 30; x < w - 30; x += 10) { const d = Math.hypot(x - mx, y - my); if (d < 150 + R() * 10) { pen = false; continue; } const yy = y + Math.sin(x * .012 + y * .03) * 4; pen ? g.lineTo(x, yy) : g.moveTo(x, yy); pen = true; } g.stroke(); }
  g.fillStyle = '#fff'; g.beginPath(); g.arc(mx, my, 92, 0, 7); g.fill(); g.lineWidth = 5; g.stroke();
  g.fillStyle = INK; for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2, r = k % 2 ? 122 : 142; g.beginPath(); g.moveTo(mx + Math.cos(a - .05) * 102, my + Math.sin(a - .05) * 102); g.lineTo(mx + Math.cos(a) * r, my + Math.sin(a) * r); g.lineTo(mx + Math.cos(a + .05) * 102, my + Math.sin(a + .05) * 102); g.fill(); }
  g.lineWidth = 4; g.beginPath(); g.arc(mx - 28, my - 14, 8, 0, 7); g.arc(mx + 30, my - 14, 8, 0, 7); g.fill(); g.beginPath(); g.arc(mx, my + 14, 36, .3, 2.8); g.stroke();
  for (let i = 0; i < 26; i++) { const x = 60 + R() * 860, y = 50 + R() * 330; g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 15, 0, 7); g.fill(); g.fillStyle = INK; g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5, r = k % 2 ? 4 : 11; g.lineTo(x + Math.sin(a) * r, y - Math.cos(a) * r); } g.fill(); }
  // hills
  const hill = (y0, a, f, p) => { const pts = [[30, h - 30]]; for (let x = 30; x <= w - 30; x += 20) pts.push([x, y0 - Math.sin(x * f + p) * a]); pts.push([w - 30, h - 30]); return pts; };
  const h1 = hill(570, 60, .004, .2); g.fillStyle = '#fff'; poly(g, h1)(); g.fill(); g.lineWidth = 5; g.stroke(); hatch(g, poly(g, h1), -.5, 17);
  // keep
  const box = (x, y, ww, hh, crown = true) => {
    const p = [[x, y + hh], [x, y]]; if (crown) { const n = Math.max(3, Math.round(ww / 34) | 1), s = ww / n; for (let k = 0; k < n; k++) { const t = k % 2 ? y + 22 : y; p.push([x + k * s, t], [x + (k + 1) * s, t]); } } p.push([x + ww, y], [x + ww, y + hh]);
    g.fillStyle = '#fff'; poly(g, p)(); g.fill(); g.lineWidth = 5; g.stroke();
    hatch(g, poly(g, [[x, y + 24], [x + ww * .42, y + 24], [x + ww * .34, y + hh], [x, y + hh]]), 0, 9);
    g.lineWidth = 1.6; for (let k = 0; k < ww * hh / 1500; k++) { const bx = x + ww * .45 + R() * ww * .4, by = y + 36 + R() * (hh - 60); g.strokeRect(bx, by, 20, 10); }
  };
  const cone = (x, y, ww, hh) => { const p = [[x - 14, y], [x + ww / 2, y - hh], [x + ww + 14, y]]; g.fillStyle = '#fff'; poly(g, p)(); g.fill(); g.lineWidth = 5; g.stroke(); hatch(g, poly(g, [[x - 14, y], [x + ww / 2, y - hh], [x + ww * .55, y]]), 1.2, 9); g.beginPath(); g.moveTo(x + ww / 2, y - hh); g.lineTo(x + ww / 2, y - hh - 52); g.stroke(); g.fillStyle = INK; poly(g, [[x + ww / 2, y - hh - 52], [x + ww / 2 + 54, y - hh - 40], [x + ww / 2, y - hh - 24]])(); g.fill(); };
  const win = (x, y, s = 1) => { g.fillStyle = INK; g.beginPath(); g.moveTo(x - 9 * s, y + 24 * s); g.lineTo(x - 9 * s, y); g.quadraticCurveTo(x, y - 20 * s, x + 9 * s, y); g.lineTo(x + 9 * s, y + 24 * s); g.fill(); };
  box(330, 330, 110, 300, false); cone(330, 330, 110, 150); box(440, 440, 330, 200); box(545, 270, 130, 370); box(770, 370, 100, 270, false); cone(770, 370, 100, 130);
  win(400, 400, 1.2); win(630, 350, 1.4); win(630, 430, 1.4); win(835, 440, 1.1); win(720, 520, 1.2);
  g.fillStyle = INK; g.beginPath(); g.moveTo(570, 640); g.lineTo(570, 575); g.quadraticCurveTo(610, 515, 650, 575); g.lineTo(650, 640); g.fill();
  const h2 = hill(690, 46, .006, 2.6); g.fillStyle = '#fff'; poly(g, h2)(); g.fill(); g.lineWidth = 5; g.stroke(); hatch(g, poly(g, h2), .28, 15);
  g.fillStyle = '#fff'; poly(g, [[596, 640], [628, 640], [700, 742], [560, 868], [430, 868], [606, 740]])(); g.fill(); g.lineWidth = 3; g.stroke();
  const tree = (x, y, s) => { g.fillStyle = '#fff'; g.beginPath(); for (let k = 0; k <= 30; k++) { const a = k / 30 * Math.PI * 2, r = (52 + Math.sin(k * 2.5) * 9) * s; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 1.15); } g.fill(); g.lineWidth = 4; g.stroke(); const o = () => { g.beginPath(); g.ellipse(x - 12 * s, y + 6 * s, 34 * s, 46 * s, 0, 0, 7); }; hatch(g, o, .8, 8); g.lineWidth = 11 * s; g.beginPath(); g.moveTo(x, y + 56 * s); g.lineTo(x, y + 104 * s); g.stroke(); };
  tree(150, 640, 1.2); tree(270, 700, 1); tree(1010, 650, 1.1); tree(1160, 700, 1.4); tree(1290, 650, 1);
  g.lineWidth = 9; g.strokeRect(20, 20, w - 40, h - 40); g.lineWidth = 2.5; g.strokeRect(34, 34, w - 68, h - 68);
});

const oak = plate(1300, 860, (g, w, h) => {
  const leaf = (x, y, a, s) => {
    g.save(); g.translate(x, y); g.rotate(a); g.scale(s, s);
    const side = sg => { const p = []; for (let t = 0; t <= 1.001; t += .02) { const e = Math.sin(Math.PI * Math.min(1, t * 1.02)) ** .7 * 62; p.push([t * 270, sg * (e * (.72 + .3 * Math.sin(t * 27 - 1)) + 2)]); } return p; };
    const p = [...side(-1), ...side(1).reverse()]; g.fillStyle = '#fff'; poly(g, p)(); g.fill(); g.lineWidth = 5; g.stroke();
    g.save(); poly(g, side(1).concat([[270, 0], [0, 0]]))(); g.clip(); g.lineWidth = 2.2; for (let k = -5; k < 60; k++) { g.beginPath(); g.moveTo(k * 7, 0); g.lineTo(k * 7 + 36, 80); g.stroke(); } g.restore();
    g.lineWidth = 4; g.beginPath(); g.moveTo(-34, 0); g.quadraticCurveTo(120, -7, 268, 0); g.stroke(); g.lineWidth = 2.6; for (let k = 1; k < 7; k++) { g.beginPath(); g.moveTo(k * 37, -2); g.lineTo(k * 37 + 30, -44 + Math.abs(3.5 - k) * 6); g.stroke(); }
    g.restore();
  };
  const gall = (x, y, r) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.lineWidth = 5; g.stroke(); g.lineWidth = 2.3; for (let k = 0; k < 15; k++) { g.beginPath(); g.arc(x - r * .12 - k * 1.2, y - r * .16 - k * 1.2, r * (1.04 - k * .012), .1 + k * .035, 2.3 - k * .05); g.stroke(); } g.fillStyle = INK; g.beginPath(); g.arc(x - r * .3, y - r * .2, r * .11, 0, 7); g.fill(); };
  const wood = () => { g.beginPath(); g.moveTo(60, 660); g.bezierCurveTo(360, 560, 520, 520, 720, 420); g.bezierCurveTo(880, 340, 1000, 260, 1220, 210); g.lineTo(1224, 226); g.bezierCurveTo(1010, 290, 900, 380, 740, 458); g.bezierCurveTo(560, 566, 380, 610, 70, 712); g.closePath(); };
  leaf(360, 590, 1.05, .98); leaf(520, 530, -1.5, 1.12); leaf(760, 425, .85, 1.15); leaf(860, 360, -1.75, 1); leaf(1010, 285, .75, .95); leaf(250, 620, -1.75, .95);
  g.fillStyle = '#fff'; wood(); g.fill(); g.lineWidth = 5; g.stroke(); hatch(g, wood, -.35, 8);
  gall(640, 560, 60); gall(560, 620, 44); gall(1000, 210, 50); gall(420, 480, 40); gall(1120, 330, 36);
});

const doc = await PDFDocument.create();
doc.setTitle('The Lantern of the Scriptorium'); doc.setAuthor('A Brother of the Candle'); doc.setSubject('A sample manuscript');
const F = { r: await doc.embedFont(StandardFonts.TimesRoman), i: await doc.embedFont(StandardFonts.TimesRomanItalic), b: await doc.embedFont(StandardFonts.TimesRomanBold) };
const W = 420, H = 595, M = 52; let page, y; const ink = rgb(.12, .09, .07);
const np = () => { page = doc.addPage([W, H]); y = H - 58; };
const centre = (t, s, f = F.r) => { page.drawText(t, { x: (W - f.widthOfTextAtSize(t, s)) / 2, y: y -= s * 1.25, size: s, font: f, color: ink }); };
const head = (t, s = 21) => { y -= 6; centre(t, s, F.b); y -= 12; };
const sub = t => { y -= 12; page.drawText(t, { x: M, y: y -= 14, size: 13.5, font: F.b, color: ink }); y -= 5; };
function para(t, { f = F.r, s = 11, x = M, w = W - 2 * M, first = true } = {}) {
  let line = '', ind = first ? 14 : 0; const out = [];
  for (const wd of t.split(' ')) { const n = line ? line + ' ' + wd : wd; if (f.widthOfTextAtSize(n, s) > w - (out.length ? 0 : ind)) { out.push(line); line = wd; } else line = n; } out.push(line);
  out.forEach((l, k) => page.drawText(l, { x: x + (k ? 0 : ind), y: y -= s * 1.36, size: s, font: f, color: ink }));
}
async function pic(png, w, cap) { const im = await doc.embedPng(png), h = im.height / im.width * w; y -= 12; page.drawImage(im, { x: (W - w) / 2, y: y -= h, width: w, height: h }); y -= 6; centre(cap, 9.5, F.i); y -= 6; }

np(); y -= 40; centre('The Lantern of', 30, F.b); centre('the Scriptorium', 30, F.b); y -= 16; centre('being a small manual for those who make books by hand', 11.5, F.i); await pic(castle, 316, 'Plate I. The house on the hill, where the lamp is kept.');
y -= 8; centre('Set down in the long nights of winter', 11, F.i); centre('for whoever sits next at this desk', 11, F.i);

np(); head('Of the Making of Parchment');
para('Before there is a word there is a skin. Choose one that is pale and even, and hold it to the window, for the light is an honest judge and will show you every scar the summer left upon the beast. Lay it nine days in lime and water, and turn it morning and evening with a pole of ash.', { first: false });
para('When the hair comes away beneath the thumb, stretch the skin upon its frame with cords and small round stones. Scrape it with the curved knife while it is wet, and scrape again as it dries, drawing the pegs a little tighter each hour. The frame will sing when it is ready. A slack skin makes a sullen page.');
para('Last of all, rub it with pumice and chalk until it drinks the ink but does not spill it. Prick the margins with an awl, and rule your lines so faintly that only the scribe will ever know they were there.');
sub('How a good sheet is known');
for (const t of ['It is quiet in the hand, and does not crackle when it is turned.', 'It is the same colour on the flesh side as fresh cream.', 'It lies flat beneath a candle and throws no hill of shadow.']) { page.drawText('•', { x: M + 4, y: y - 15, size: 11, font: F.r, color: ink }); para(t, { x: M + 18, w: W - 2 * M - 18, first: false }); y -= 2; }

np(); head('Of Ink from the Oak');
para('The black we write with is born of an injury. A small wasp wounds the oak, and the tree, being patient, builds a round house about the wound. These houses are called galls. Gather them in autumn before the tenant has bored its door, for then they are heavy and full of bitterness.', { first: false });
await pic(oak, 268, 'Plate II. A bough of oak with five galls upon it.');
para('Crush the galls and steep them in rainwater by the hearth. Add green vitriol, and watch the brown water turn in a moment to the colour of a crow. Thicken it with gum, and stir with a stick of fig. It will write pale and darken overnight, so do not despair of a grey page at vespers; by matins it will be black.');

np(); head('Measures for Three Inks', 19);
para('These are the proportions kept in our house. Another house will tell you otherwise, and will also be right.', { first: false }); y -= 14;
const cols = [M, M + 92, M + 178, M + 250], rows = [['Ink', 'Galls', 'Vitriol', 'Gum'], ['Winter black', '3 ounces', '2 ounces', '1 ounce'], ['Soft brown', '4 ounces', '1 ounce', '1 ounce'], ['Night violet', '2 ounces', '2 ounces', '3 ounces'], ['For children', '1 ounce', 'a pinch', '1 ounce']];
const rule = (yy, t = .7) => page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: t, color: ink });
rule(y, 1.2); rows.forEach((r, k) => { r.forEach((c, j) => page.drawText(c, { x: cols[j] + 4, y: y - 16, size: 11, font: k ? F.r : F.b, color: ink })); y -= 23; rule(y, k ? .4 : 1); });
y -= 8; sub('A caution');
para('Vitriol eats what it is given. An ink too rich in it will burn through the leaf in a hundred years and leave the words as windows. If you would be read by strangers, be sparing.', { first: false });
sub('To mend a blot');
para('Do nothing at once. Let it dry, then lift it with the edge of the knife as one lifts a sleeping bird. Burnish the wound with a smooth tooth, and write again more lightly. If the blot will not be lifted, give it ears and call it a hare.', { first: false });

np(); head('Of Gold, and How It Is Laid');
para('Gold is the only colour that is also a light. All others wait for the candle to find them, but gold goes out to meet it. For this reason it is given to the first letter of a chapter, so that a reader who has lost the place in the dark may be called back to the beginning.', { first: false });
para('Make a bed of plaster and honey, and lay it on in thin coats until the letter stands above the page like a loaf. Let it dry until morning. Then breathe upon it twice, slowly, as upon a cold window. The honey wakes, and in that moment lay down the leaf.');
para('Press it through silk. Burnish it with a dog’s tooth or a smooth agate, softly at first, and then with all your courage. What is loose will fly away, and what is held will shine for longer than the hand that laid it, or the house, or the hill.');
sub('What the apprentice must not do');
para('He must not sneeze. He must not open the door. He must not say that he could have done it faster.', { first: false });

np(); head('Of the Hours and the Wheel of Heaven');
para('The scribe keeps two clocks. One is the bell, which is loud and often late. The other is the wheel of stars above the cloister, which is silent and has never been late at all.', { first: false });
{ const cx = W / 2, cy = y - 128, r = 104, c = { borderColor: ink, x: cx, y: cy };
  for (const [q, t] of [[r, 1.6], [r - 6, .5], [r - 30, 1], [r - 52, .5], [30, 1], [5, 1]]) page.drawCircle({ ...c, size: q, borderWidth: t });
  for (let k = 0; k < 72; k++) { const a = k * Math.PI / 36, q = k % 6 ? r - 11 : r - 30; page.drawLine({ start: { x: cx + Math.cos(a) * (r - 6), y: cy + Math.sin(a) * (r - 6) }, end: { x: cx + Math.cos(a) * q, y: cy + Math.sin(a) * q }, thickness: k % 6 ? .4 : .9, color: ink }); }
  ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'].forEach((t, k) => { const a = Math.PI / 2 - (k + .5) * Math.PI / 6, w = F.b.widthOfTextAtSize(t, 9); page.drawText(t, { x: cx + Math.cos(a) * (r - 21) - w / 2, y: cy + Math.sin(a) * (r - 21) - 3, size: 9, font: F.b, color: ink }); });
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, a2 = a + Math.PI / 8, q = k % 2 ? 36 : 52; page.drawLine({ start: { x: cx + Math.cos(a) * q, y: cy + Math.sin(a) * q }, end: { x: cx + Math.cos(a2) * (k % 2 ? 52 : 36), y: cy + Math.sin(a2) * (k % 2 ? 52 : 36) }, thickness: 1, color: ink }); }
  for (let k = 0; k < 8; k++) page.drawCircle({ x: cx + Math.cos(k * Math.PI / 4 + .39) * 63, y: cy + Math.sin(k * Math.PI / 4 + .39) * 63, size: 2.4, color: ink });
  y = cy - r - 8; centre('Figure 1. The wheel of twelve hours, with eight fixed stars.', 9.5, F.i); y -= 8; }
para('At lauds the Plough stands upon its handle. At prime it has gone behind the kitchen roof, and there is bread. Learn the wheel by heart, for candles are dear and the sky is free, and a scribe who knows the hour will not spoil a line by hurrying toward supper.');
para('In winter the hours of the night are long and those of the day are short, though there are twelve of each. This troubles the merchants. It has never troubled the cat.');

np(); head('Of the Beasts in the Margin');
para('No page should be left quite alone. Where the words end and the vellum runs on, set some small creature there to keep them company. It need not be true to life. It is enough that it is true to the night on which it was drawn.', { first: false });
sub('The snail');
para('He is shown in combat with a knight, and he is winning. No one remembers why. He signifies patience, or else damp.', { first: false });
sub('The hare');
para('She carries a horn and hunts the hunter. Place her beneath any passage concerning the pride of great men, and say nothing if you are asked.', { first: false });
sub('The owl');
para('He sits at the foot of the leaf where the thumb will rest. Many readers have been startled awake by him, and so he has done more for learning than most masters.', { first: false });
sub('The cat');
para('She is not drawn. She walks across the page while the ink is wet, and signs it herself.', { first: false });

np(); y -= 30; head('Of the Last Leaf');
para('When the final line is written, do not rise at once. Clean the pen. Stop the ink. Sit a while with the thing you have made, for it will not belong to you again. It will go down the hill in a saddlebag and be read in rooms you cannot picture, by people whose grandmothers are not yet born.', { first: false });
para('They will hold it to the light as you held the skin. They will find the hare, and laugh, and turn the leaf. That is the whole of our craft: to sit in one small circle of candlelight and pass it, hand over hand, to another.');
y -= 26; for (const l of ['The candle is low, the ink is dry,', 'The geese go over, crying, by;', 'I leave this lamp for you to mind.', 'Be slow with it. Be true. Be kind.']) centre(l, 11.5, F.i);
writeFileSync('public/sample.pdf', await doc.save());
console.log('public/sample.pdf', doc.getPageCount(), 'pages');
