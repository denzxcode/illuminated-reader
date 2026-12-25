// Makes test/slides.pdf: a small deck with the faults real ones have (shadowed words,
// a header on every slide, typed asterisks, loose formulas, labels across photographs).
import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } from 'pdf-lib'; import { createCanvas } from '@napi-rs/canvas'; import { writeFileSync } from 'node:fs';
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
// test/photos.pdf: slides exported as pictures, with nothing in them to read.
// test/damaged.pdf: a deck on a picture background, where slide 4 is only a picture and slide 12 is broken.
// test/broken.pdf: a long document with broken pages at its start and in its middle.
{
  const { PDFNumber, PDFName } = await import('pdf-lib'), shade = (r, g, b) => { const c = createCanvas(320, 180), q = c.getContext('2d'); q.fillStyle = `rgb(${r},${g},${b})`; q.fillRect(0, 0, 320, 180); q.fillStyle = '#fff'; q.fillRect(40 + r, 60, 60, 60); return c.toBuffer('image/png'); };
  // Pages in groups of four, as most programs write them, and in place of the broken ones something that is not a page.
  const save = async (pdf, name, broken = []) => {
    await pdf.flush(); const c = pdf.context, refs = pdf.getPages().map(p => p.ref), top = pdf.catalog.get(PDFName.of('Pages')), kids = [];
    for (let i = 0; i < refs.length; i += 4) { const part = refs.slice(i, i + 4), node = c.register(c.obj({ Type: 'Pages', Parent: top, Count: part.length, Kids: part })); for (const r of part) c.lookup(r).set(PDFName.of('Parent'), node); kids.push(node); }
    c.lookup(top).set(PDFName.of('Kids'), c.obj(kids)); for (const n of broken) c.assign(refs[n - 1], PDFNumber.of(0)); writeFileSync(name, await pdf.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false }));
  };
  const full = async (pdf, r, g, b) => { const p = pdf.addPage([960, 540]); p.drawImage(await pdf.embedPng(shade(r, g, b)), { x: 0, y: 0, width: 960, height: 540 }); return p; };
  let pdf = await PDFDocument.create(); for (let i = 0; i < 5; i++) await full(pdf, 40 * i, 90, 120); await save(pdf, 'test/photos.pdf');
  pdf = await PDFDocument.create(); let A = await pdf.embedFont(StandardFonts.Helvetica); for (let n = 1; n <= 16; n++) { const p = await full(pdf, 20, 40, 60); if (n !== 4) { p.drawText('Harbour lights, number ' + n, { x: 60, y: 450, size: 40, font: A, color: rgb(1, 1, 1) }); p.drawText('The lamp on pier ' + n + ' is lit an hour before the tide turns.', { x: 60, y: 300, size: 22, font: A, color: rgb(1, 1, 1) }); } } await save(pdf, 'test/damaged.pdf', [12]);
  pdf = await PDFDocument.create(); A = await pdf.embedFont(StandardFonts.TimesRoman); for (let n = 1; n <= 20; n++) { const p = pdf.addPage([595, 842]); for (let i = 0; i < 12; i++) p.drawText('Page ' + n + ', line ' + (i + 1) + ': the ferry crossed the harbour twice before the fog came down.', { x: 60, y: 740 - i * 16, size: 11, font: A }); } await save(pdf, 'test/broken.pdf', [3, 12]);
}
// test/forms.pdf: the same ruled form on five pages, a table with one very long cell, small code
// at the end of long lines, and words over and under a line that are not fractions.
{
  const pdf = await PDFDocument.create(), T = await pdf.embedFont(StandardFonts.TimesRoman), C = await pdf.embedFont(StandardFonts.Courier), k = rgb(0, 0, 0); let p;
  const at = (t, x, y, size = 11, font = T) => p.drawText(t, { x, y: 842 - y, size, font, color: k }), line = (x0, y0, x1, y1) => p.drawLine({ start: { x: x0, y: 842 - y0 }, end: { x: x1, y: 842 - y1 }, thickness: 0.8, color: k }), page = () => p = pdf.addPage([595, 842]);
  const ruled = (X, Y) => { for (const y of Y) line(X[0], y, X.at(-1), y); for (const x of X) line(x, Y[0], x, Y.at(-1)); };
  ['May', 'June', 'July', 'August', 'October'].forEach((m, n) => {
    page(); at('Hours worked at the harbour in ' + m, 60, 90); const X = [60, 160, 260, 380, 530], Y = [120, 145, 170, 195, 220, 245, 270, 295]; ruled(X, Y);
    ['Day', 'Start', 'End', 'Work done'].forEach((t, i) => at(t, X[i] + 6, 137)); ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].forEach((d, i) => [d, 7 + (n + i) % 3 + '.30', 15 + (n + i) % 4 + '.00', ['Stones', 'Sand', 'Ropes', 'Paint'][(n + i) % 4] + ' in ' + m].forEach((t, j) => at(t, X[j] + 6, 162 + i * 25)));
  });
  page(); at('What each part of the work needs', 60, 40); const X = [60, 130, 530], Y = [50, 70, 800]; ruled(X, Y); at('Part', 66, 64); at('Notes', 136, 64); at('Wall', 66, 84); for (let i = 1; i <= 69; i++) at(i === 69 ? 'lastly rest' : 'row ' + i + ' of the wall needs ' + (i + 4) + ' stones from the quarry, sand from the beach and two people', 136, 82 + (i - 1) * 10.4, 10);
  page(); ['Every tide the keeper writes the height of the water in the book and', 'then calls', 'the harbour office, where someone checks the number against the one', 'from the day before and says whether the gate may be opened or not.', 'On most days the gate is opened, and the boats that have been waiting', 'since the morning leave one after the other in the order they came.', 'If the numbers do not agree the keeper measures the water once more', 'and writes down both, with the time and the name of whoever was there.', 'A page of the book lasts about a week, and a full book is kept in the', 'office for ten years before it is given to the museum on the hill.'].forEach((t, i) => at(t, 60, 90 + i * 15)); at('readTide()', 60 + T.widthOfTextAtSize('since the morning leave one after the other in the order they came.', 11) + 3, 165, 9, C); at('openGate()', 60 + T.widthOfTextAtSize('and writes down both, with the time and the name of whoever was there.', 11) + 3, 195, 9, C);
  page(); at('The two groups were measured on the same day, and both are given here.', 60, 90); at('Group A', 200, 130); line(198, 134, 246, 134); at('Mean SD', 199, 147); at('Jane Doe', 202, 230); line(196, 234, 252, 234); at('Signature', 201, 247);
  at('The speed of the ferry is v =', 60, 330); at('distance', 196, 322, 9); line(195, 326.5, 230, 326.5); at('time', 204, 337, 9); at('as before.', 236, 330);
  // A table of fees with joined headings, on a page with a coloured band and rows of dots right up to the table.
  page(); p.drawRectangle({ x: 0, y: 622, width: 595, height: 220, color: rgb(0.96, 0.96, 0.96) }); for (let y = 100; y < 235; y += 12) for (let x = 5; x < 595; x += 12) p.drawRectangle({ x, y: 842 - y, width: 1.4, height: 1.4, color: rgb(0.8, 0.8, 0.8) });
  p.drawRectangle({ x: 44, y: 842 - 512, width: 508, height: 344, color: rgb(0.1, 0.75, 0.95) }); at('Fees for boats that live here', 180, 184); at('Fees for all other boats', 380, 184); at('Name', 60, 184); const W = [50, 170, 230, 290, 350, 410, 470, 546]; ['Berth', 'Water', 'Total', 'Berth', 'Water', 'Total'].forEach((t, i) => at(t, W[i + 1] + 8, 204));
  for (let r = 0; r < 14; r++) for (let c = 0; c < 7; c++) { p.drawRectangle({ x: W[c], y: 842 - 232 - r * 20, width: W[c + 1] - W[c], height: 20, color: rgb(0.85, 0.95, 1), borderColor: k, borderWidth: 0.6 }); at(c ? String(10 + c) + ',' + (100 + r * 37) : ['Swallow', 'Amazon', 'Curlew', 'Heron', 'Gannet', 'Plover', 'Dunlin'][r % 7] + (r > 6 ? ' the second' : ''), W[c] + 6, 226 + r * 20); }
  writeFileSync('test/forms.pdf', await pdf.save({ useObjectStreams: false }));
}
// test/typed.pdf: a deck set in a typewriter font from beginning to end.
// test/icons.pdf: a row of the same small picture before two photographs that overlap, and code with deep indents and comments in a column.
{
  let pdf = await PDFDocument.create(), C = await pdf.embedFont(StandardFonts.Courier), B = await pdf.embedFont(StandardFonts.CourierBold), p; const k = rgb(0, 0, 0), at = (t, x, y, size, font) => p.drawText(t, { x, y: 540 - y, size, font, color: k });
  'one two three four'.split(' ').forEach(n => { p = pdf.addPage([960, 540]); at('Lesson ' + n, 60, 70, 40, B); at('- The first boat of lesson ' + n + ' leaves the harbour', 60, 160, 22, C); at('  before the sun is up', 60, 188, 22, C); at('- Another boat follows', 60, 230, 22, C); });
  p = pdf.addPage([960, 540]); at('Lesson five', 60, 70, 40, B); ['for (let i = 0; i < 3; i++) {', '  boats[i].leave();', '}'].forEach((t, i) => at(t, 60, 160 + i * 28, 22, C)); writeFileSync('test/typed.pdf', await pdf.save({ useObjectStreams: false }));
  pdf = await PDFDocument.create(); C = await pdf.embedFont(StandardFonts.Courier); const H = await pdf.embedFont(StandardFonts.Helvetica), png = async col => { const c = createCanvas(40, 30), q = c.getContext('2d'); q.fillStyle = col; q.fillRect(0, 0, 40, 30); return pdf.embedPng(c.toBuffer('image/png')); }, icon = await png('#208040'), red = await png('#c03020'), blue = await png('#2040c0');
  p = pdf.addPage([960, 540]); at('Ropes and knots', 60, 200, 60, H); at('A short course', 60, 280, 30, H);
  p = pdf.addPage([960, 540]); at('Two harbours', 60, 70, 40, H); const key = p.node.newXObject('Icon', icon.ref); // as Word writes them: one step each, which the reader's PDF library packs into one
  for (let i = 0; i < 4; i++) p.pushOperators(pushGraphicsState(), concatTransformationMatrix(20, 0, 0, 20, 60 + i * 40, 400), drawObject(key), popGraphicsState()); p.drawImage(red, { x: 60, y: 60, width: 400, height: 260 }); p.drawImage(blue, { x: 380, y: 30, width: 400, height: 260 });
  p = pdf.addPage([960, 540]); at('Steps in code', 60, 70, 40, H); [['let a = 1;          // first', 0], ['let bcd = 2;        // second', 0], ['tie(a);', 4], ['pull(b);', 18], ['let go;', 24]].forEach(([t, n], i) => at(t, 60 + n * 12, 160 + i * 26, 20, C));
  p = pdf.addPage([960, 540]); at('The end', 60, 70, 40, H); at('Practise on a short rope first.', 60, 200, 24, H); writeFileSync('test/icons.pdf', await pdf.save({ useObjectStreams: false }));
}
