# Illuminated reader

A browser PDF reader that turns any PDF into a 3D leather-bound manuscript you can flip through on a candlelit desk.

- **Illuminated view** sets the PDF's text again on parchment, with blackletter headings, drop caps and painted margins. Tables, charts and formulas are kept as pictures.
- **Original view** prints the PDF page onto the parchment as it is. Use this one when the layout matters.
- **Read** moves the camera straight over the pages.

PDFs are opened in your browser and aren't uploaded anywhere.

## Run it

```
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`.

## Controls

| Action | How |
| --- | --- |
| Turn the page | Arrow keys, the arrows at the bottom, or click the outer edge of a page |
| Read from above | `F` or the Read button |
| Switch view | `V` or the view buttons |
| Look around | Drag, and scroll to zoom |

## Where things are

| File | What it does |
| --- | --- |
| `src/pdf.js` | Reads a PDF and works out headings, columns, tables and figures |
| `src/illuminate.js` | Lays out and paints the manuscript pages |
| `src/book.js` | The book, its cover and the page curl |
| `src/scene.js` | Desk, candlelight and camera |
| `scripts/make-set.py` | Models the candles, inkpot and quill in Blender and bakes their light |
| `scripts/make-sample.mjs` | Makes the sample book |

Made with Three.js, pdf.js and Blender. AI coding agents wrote the code.
