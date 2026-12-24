# 3D book reader

Opens any PDF in the browser as a black and white hardcover you can flip through. There is a white book in a sunlit room and a black one in a dark room.

- **Book view** sets the PDF's text again in Times New Roman, with drop caps and pen drawings at the chapter openings. Tables, charts and formulas are kept as pictures.
- **Original view** prints the PDF page onto the paper as it is. Use this one when the layout matters.
- **Read** moves the camera straight over the pages, where you can also select text.

PDFs, reading places and notes are kept in your browser and aren't uploaded anywhere.

## Run it

```
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`. With the dev server running on port 5199, `npm test` runs the browser checks in Edge.

## Controls

| Action | How |
| --- | --- |
| Turn the page | Drag a page's edge, click it, swipe, or use the arrow keys |
| Read from above | `F` or the Read button |
| Switch view | `V` or the view buttons |
| White or black paper, text size | The Paper menu, or `D` for the paper |
| Reading glass | `G`, then scroll to change its strength |
| Contents, find | `C`, `/` |
| Pen, highlighter, eraser | The Mark button |
| Enlarge a picture or an original page | Click it |
| Notes and highlights | Select some words, or press `N` |
| Look around | Drag the table, and scroll to zoom |

## Where things are

| File | What it does |
| --- | --- |
| `src/extract.js` | Reads a PDF and works out headings, columns, tables and figures |
| `src/page.js` | Lays out and prints the pages |
| `src/book.js` | The book, its cover and the page curl |
| `src/scene.js` | Table, light, camera and reading glass |
| `src/tools.js` | Dragging pages, marks, find and contents |
| `src/shelf.js`, `src/store.js` | The shelf and what the browser remembers |
| `test/check.mjs` | The browser checks |

## Credits

- Drawings: Arthur Rackham, from [Aesop's Fables](https://archive.org/details/aesopsfables00aeso) and [Peter Pan in Kensington Gardens](https://archive.org/details/peterpaninkensin00barr2), both 1912 editions scanned by the Internet Archive. `scripts/make-art.mjs` cleans up the scans and makes the versions for black paper.
- Sample book: Aesop's Fables, translated by George Fyler Townsend, from [Project Gutenberg](https://www.gutenberg.org/ebooks/21).

Made with Three.js and pdf.js.
