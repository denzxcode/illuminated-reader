// Opens a PDF in the browser.
import * as pdfjs from 'pdfjs-dist';
import Worker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';

import { Source } from './extract.js';

const base = new URL('pdfjs/', document.baseURI).href;
let worker;

export async function openPdf(data) {
  worker ??= new pdfjs.PDFWorker({ port: new Worker(), verbosity: pdfjs.VerbosityLevel.ERRORS });
  const task = pdfjs.getDocument({ fontExtraProperties: true,
    data, worker, verbosity: pdfjs.VerbosityLevel.ERRORS,
    cMapUrl: base + 'cmaps/', cMapPacked: true,
    standardFontDataUrl: base + 'standard_fonts/',
    wasmUrl: base + 'wasm/', iccUrl: base + 'iccs/',
  });
  const pdf = await task.promise;
  const info = (await pdf.getMetadata().catch(() => null))?.info ?? {};
  return new Source(pdf, info, task);
}
