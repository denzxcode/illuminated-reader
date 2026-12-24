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
slide('The Sun', 'Spring tides'); at('End of the lecture', 86, 200, 26);
writeFileSync('test/slides.pdf', await pdf.save({ useObjectStreams: false })); console.log('test/slides.pdf');
