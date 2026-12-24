// Makes test/slides.pdf: a small deck with the faults real ones have (shadowed words,
// a header on every slide, typed asterisks, loose formulas, labels across photographs).
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'; import { createCanvas } from '@napi-rs/canvas'; import { writeFileSync } from 'node:fs';
const pdf = await PDFDocument.create(), T = await pdf.embedFont(StandardFonts.TimesRoman), I = await pdf.embedFont(StandardFonts.TimesRomanItalic), S = await pdf.embedFont(StandardFonts.Symbol), W = 794, H = 595;
const yellow = rgb(1, 1, 0), red = rgb(1, 0.2, 0.2), pink = rgb(1, 0, 1), orange = rgb(1, 0.6, 0.4), grey = rgb(0.4, 0.4, 0.4);
const c = createCanvas(400, 300), g = c.getContext('2d'); for (let i = 0; i < 300; i++) { g.fillStyle = `rgb(${90 + i / 3},${80 + i / 4},${70 + i / 5})`; g.fillRect(0, i, 400, 1); } g.fillStyle = '#ddd'; g.beginPath(); g.arc(200, 120, 60, 0, 7); g.fill(); const photo = await pdf.embedPng(c.toBuffer('image/png'));
let p; const at = (t, x, y, size, color = yellow, font = T) => p.drawText(t, { x, y: H - y, size, font, color }), shadow = (t, x, y, size, color) => { at(t, x + 1.7, y + 1.7, size, grey); at(t, x, y, size, color); };
const slide = (section, title) => { p = pdf.addPage([W, H]); p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(0, 0, 0) }); if (section !== undefined) at('Physics of the sea', 250, 50, 36, orange, I); if (section) at(section, 330, 92, 30, pink); if (title) shadow(title, 34, 138, 28, red); };
slide(); at('Oceans', 150, 70, 44, orange); at('The Tides', 150, 130, 34, pink);
slide('The Moon', 'High water'); shadow('*The sea rises twice a day in most places', 86, 200, 26, yellow); shadow('on the coast', 86, 238, 26, yellow); shadow('*It falls again about six hours later', 86, 290, 26, yellow);
slide('The Moon', 'High water'); at('*Causes', 86, 200, 26); at('*Pull of the Moon', 130, 245, 26); at('*Spin of the Earth', 86, 290, 26);
slide('The Moon', 'Low water'); p.drawImage(photo, { x: 250, y: 120, width: 400, height: 300 }); at('Harbour at low water', 150, 400, 26);
slide('The Sun', 'Pull of gravity'); at('2', 206, 251, 60, yellow, T); at('\u2207', 150, 280, 80, yellow, S); at('\u03A6', 240, 280, 80, yellow, S); at('=', 310, 280, 80, yellow, S); at('\u03BA', 365, 280, 80, yellow, S); at('\u03C1', 415, 280, 80, yellow, S); at('E=mc', 150, 450, 26); at('2', 150 + T.widthOfTextAtSize('E=mc', 26) + 1, 440, 16);
slide('The Sun', 'Neap tides'); at('*Sun and Moon at right angles', 86, 200, 26);
slide('The Sun', 'Neap tides'); at('*Sun and Moon at right angles', 86, 200, 26); at('*Smallest range of the month', 86, 250, 26);
slide('The Sun', 'Spring tides'); at('*Sun and Moon in line', 86, 200, 26); at('*Largest range of the month', 86, 250, 26);
slide('The Sun', 'Spring tides'); at('End of the lecture', 86, 200, 26); p.drawRectangle({ x: W - 0.6, y: 0, width: 0.6, height: H, color: rgb(1, 1, 1) }); // a background that stops short
// Modern slides: a table on its own, cards side by side, and a source line at the foot.
const line = (x0, y0, x1, y1) => p.drawLine({ start: { x: x0, y: H - y0 }, end: { x: x1, y: H - y1 }, thickness: 1, color: grey });
slide('The Sun', 'Tide table'); const X = [80, 260, 460, 700], Y = [180, 220, 260, 300]; for (const y of Y) line(X[0], y, X[3], y); for (const x of X) line(x, Y[0], x, Y[3]);
[['Day', 'High', 'Low'], ['Monday', '4.1 metres', '0.9 metres'], ['Tuesday', '4.4 metres', '0.7 metres']].forEach((r, i) => r.forEach((t, k) => at(t, X[k] + 8, Y[i] + 26, 20)));
slide('The Sun', 'Two kinds of coast'); at('12 miles', 600, 440, 60); at('Both kinds are found on the same island, a few miles from each other', 60, 190, 18); [['Rocky shore', 'Waves break early and', 'leave deep pools behind'], ['Sandy shore', 'Waves run a long way', 'and leave the sand flat']].forEach(([h, a, b], k) => { at(h, 60 + k * 360, 250, 26); at(a, 60 + k * 360, 285, 18); at(b, 60 + k * 360, 308, 18); }); at('Source: Harbour office, 2026', 60, 570, 12);
// A graph laid over a box of text, hiding the end of a sentence, and two photographs that overlap.
const blue = createCanvas(400, 300), b = blue.getContext('2d'); b.fillStyle = '#2040c0'; b.fillRect(0, 0, 400, 300); const graph = await pdf.embedPng(blue.toBuffer('image/png'));
slide('The Sun', 'Speed of a wave'); p.drawRectangle({ x: 20, y: 90, width: 700, height: 370, color: rgb(0.65, 0.65, 0.65) }); const ink = rgb(0, 0, 0), sum = (t, x, y) => at(t, x, y, 30, ink); sum('d', 120, 260); sum('=', 145, 260); sum('v', 185, 240); sum('H', 183, 282); sum('=', 215, 260); sum('cz', 247, 240); sum('H', 250, 282);
at('H = depth of the water', 380, 230, 22, ink); at('v = speed of the wave', 380, 260, 22, ink); at('Waves in deep water move away from the shore much faster', 60, 400, 22, ink); at('than waves in the shallows.', 60, 432, 22, ink); p.drawImage(graph, { x: 284, y: 85, width: 480, height: 320 });
slide('The Sun', 'Two harbours'); p.drawImage(photo, { x: 60, y: 200, width: 360, height: 220 }); p.drawImage(graph, { x: 340, y: 80, width: 360, height: 220 });
writeFileSync('test/slides.pdf', await pdf.save({ useObjectStreams: false })); console.log('test/slides.pdf');

// test/code.pdf: a template whose decoration touches everything, with program code and a row of boxes.
{
  const pdf = await PDFDocument.create(), A = await pdf.embedFont(StandardFonts.Helvetica), C = await pdf.embedFont(StandardFonts.Courier), k = rgb(0, 0, 0), olive = rgb(0.8, 0.8, 0.6);
  for (let n = 1; n <= 9; n++) {
    const p = pdf.addPage([720, 540]), at = (t, x, y, size, font = A) => p.drawText(t, { x, y: 540 - y, size, font, color: k }), box = (x, y, w, h, o) => p.drawRectangle({ x, y: 540 - y - h, width: w, height: h, ...o });
    box(0, 0, 60, 380, { color: olive }); box(50, 90, 640, 2, { color: k }); box(500, 86, 190, 12, { color: rgb(0.6, 0.6, 0.6) }); box(0, 380, 60, 2, { color: k });
    at('Loops, part ' + 'one two three four five six seven eight nine'.split(' ')[n - 1], 80, 70, 40); box(62, 104, 600, 180, { borderColor: k, borderWidth: 1 });
    ['for (int i = 0; i < ' + n + '; i += 1)', '{', '    printf("%d", list[i]);', '}'].forEach((t, i) => at(t.trimStart(), 80 + (t.length - t.trimStart().length) * 8.4, 130 + i * 17, 14, C));
    if (n === 5) [4, 8, 15, 16, 23, 42].forEach((v, i) => { box(120 + i * 30, 330, 30, 26, { color: olive, borderColor: k, borderWidth: 1 }); at(String(v), 126 + i * 30, 349, 16); });
  }
  writeFileSync('test/code.pdf', await pdf.save({ useObjectStreams: false }));
}
// test/pages.pdf: an article saved from a web site, a table with joined rows, and a list of references.
{
  const pdf = await PDFDocument.create(), T = await pdf.embedFont(StandardFonts.TimesRoman), B = await pdf.embedFont(StandardFonts.TimesRomanBold), Z = await pdf.embedFont(StandardFonts.ZapfDingbats), k = rgb(0, 0, 0); let p;
  const at = (t, x, y, size = 11, font = T) => p.drawText(t, { x, y: 842 - y, size, font, color: k }), line = (x0, y0, x1, y1) => p.drawLine({ start: { x: x0, y: 842 - y0 }, end: { x: x1, y: 842 - y1 }, thickness: 0.8, color: k });
  const flow = (t, x, y, w, inset = 0) => { let l = ''; for (const q of t.split(' ')) { if (T.widthOfTextAtSize(l + ' ' + q, 11) > w) { at(l, x, y); if (l && inset) { x += inset; w -= inset; inset = 0; } y += 15; l = q; } else l = l ? l + ' ' + q : q; } at(l, x, y); return y + 15; };
  const words = 'The harbour wall was built in three summers by people who had never seen the plans and who argued about them every evening. ';
  for (let n = 1; n <= 3; n++) {
    p = pdf.addPage([595, 842]); p.drawRectangle({ x: 30, y: 60, width: 500, height: 740, color: rgb(1, 1, 1) }); p.drawRectangle({ x: 30, y: 60, width: 60, height: 40, color: rgb(0.9, 0.9, 0.9) });
    at('How the wall was built, day ' + n, 60, 100, 11, B); let y = flow((words + 'Day ' + n + ' was dry. ').repeat(3), 60, 125, 440); line(60, 127, 180, 127); line(200, 142, 330, 142); flow(words.repeat(4), 60, y + 10, 440); line(60, y + 12, 160, y + 12);
  }
  p = pdf.addPage([595, 842]); at('Things to bring', 60, 80, 11, B); ['A coat that keeps out the rain', 'Bread and cheese for the evening'].forEach((t, i) => { at('\u27A1', 70, 105 + i * 18, 11, Z); at(t, 90, 105 + i * 18); });
  const X = [60, 110, 180, 500], Y = [170, 192, 214, 236, 258, 280]; for (const y of Y) line(X[0], y, X[3], y); [0, 3].forEach(i => line(X[i], Y[0], X[i], Y[5])); [1, 2].forEach(i => { line(X[i], Y[0], X[i], Y[2]); line(X[i], Y[3], X[i], Y[5]); });
  [['Week', 'Date', 'Work'], ['1', '9 May', 'Clearing the old stones from the harbour'], ['Everything from here on depends on the weather'], ['2', '16 May', 'Laying the first row of new stones'], ['3', '23 May', 'Filling the middle with sand and gravel']].forEach((r, i) => r.forEach((t, j) => at(t, X[j] + 5, Y[i] + 15)));
  p = pdf.addPage([595, 842]); let y = 80; at('References', 60, y, 11, B); y += 25; for (const [who, year] of [['Abbott', 1901], ['Barlow', 1912], ['Carver', 1923], ['Dunmore', 1934], ['Ellery', 1945]]) y = flow(who + ' (' + year + ') Notes on the building of harbour walls in the north, with drawings of the older stones and a short account of the people who cut them. Harbour Press', 60, y, 440, 22);
  // Notes in the margin, a letter on its own near the top, and bold words that run over a line.
  const I = await pdf.embedFont(StandardFonts.TimesRomanItalic), bar = (x0, x1, y) => p.drawRectangle({ x: x0, y: 842 - y, width: x1 - x0, height: 0.6, color: k });
  p = pdf.addPage([595, 842]); at('Measure the wall with respect to', 170, 60); at('x', 316, 60, 11, I); at('before the tide.', 325, 60); y = flow(words.repeat(5), 170, 90, 330);
  at('Never leave the stones wet (they will not hold when', 170, y + 14, 11, B); at('the sand is laid) and cover them.', 170, y + 29, 11, B); flow(words.repeat(6), 170, y + 58, 330);
  [['1. Taken from the', 120], ['town records.', 130], ['2. The plans were', 260], ['found much later.', 270]].forEach(([t, y]) => at(t, 60, y, 8));
  // A formula on its own line, a fraction inside a sentence, and a root.
  p = pdf.addPage([595, 842]); at('The height of the water is found from the width of the channel in this way.', 60, 120);
  at('h =', 250, 160, 11, I); at('a + b', 276, 152, 11, I); at('c', 286, 167, 11, I); bar(274, 304, 156.5);
  at('Here the slope of the harbour wall is', 60, 210); at('x + 1', 238, 203, 9, I); at('x', 246, 217, 9, I); bar(236, 262, 206.5); at('for every stone above the water line.', 268, 210);
  // Words drawn as shapes: nothing in the file can be read as text.
  p = pdf.addPage([595, 842]); for (let i = 0; i < 400; i++) p.drawRectangle({ x: 60 + (i % 40) * 11, y: 760 - Math.floor(i / 40) * 30, width: 1 + i % 3, height: 7, color: k });
  writeFileSync('test/pages.pdf', await pdf.save({ useObjectStreams: false }));
}
