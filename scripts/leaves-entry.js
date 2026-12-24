export * from '../src/page.js'; export { loader } from '../src/art.js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'; import { Source } from '../src/extract.js';
export async function openPdf(data) { const task = pdfjs.getDocument({ fontExtraProperties: true, data, verbosity: 0, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/' }), pdf = await task.promise; return new Source(pdf, (await pdf.getMetadata()).info, task); }
