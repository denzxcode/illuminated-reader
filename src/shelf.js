// The shelf: every PDF opened here, as its own bound cover.
import { store, prefs, savePrefs } from './store.js';
import { coverPicture } from './textures.js';
import { coverArt, foil } from './art.js';

const $ = id => document.getElementById(id);
export function shelf(app) {
  const box = $('shelf'), grid = $('books');
  const card = r => {
    const li = document.createElement('li'), b = document.createElement('button'), c = document.createElement('canvas'), t = document.createElement('b'), s = document.createElement('span'); c.width = 320; c.height = 450; b.className = 'book';
    t.textContent = r.title; const p = r.place?.pg || 0; s.textContent = app.doc?.id === r.id ? 'Open now' : p > 1 ? `Page ${p} of ${r.pages}` : r.pages ? `${r.pages} ${r.pages === 1 ? 'page' : 'pages'}` : 'Included'; b.append(c, t, s); b.onclick = async () => { box.close(); if (!await app.openShelved(r.id)) app.notice('That book is no longer stored in this browser. Open its PDF again.', true); };
    foil(coverArt(r.title)).catch(() => null).then(a => coverPicture(c, r.title, r.author || '', a, app.theme === 'dark')); li.append(b);
    if (r.id !== 'sample' && app.doc?.id !== r.id) { const x = document.createElement('button'); x.className = 'remove'; x.textContent = 'Remove'; x.setAttribute('aria-label', `Remove ${r.title}`); x.onclick = () => remove(r, li); li.append(x); } return li;
  };
  async function remove(r, li) { // gone from the shelf at once, from storage only when the undo has passed
    li.remove(); gone.add(r.id); note(); const t = setTimeout(() => finish(r.id), 7200); $('shelfnote').replaceChildren(`Removed “${r.title}”. `); const u = document.createElement('button'); u.textContent = 'Undo'; u.onclick = () => { clearTimeout(t); back(r.id); $('shelfnote').textContent = ''; fill(); }; $('shelfnote').append(u); setTimeout(() => { if ($('shelfnote').contains(u)) $('shelfnote').textContent = ''; }, 7200);
  }
  // Removals still waiting out their undo are noted, so one cut short by closing
  // the page is finished the next time the reader opens.
  const gone = new Set(prefs.gone), note = () => { prefs.gone = [...gone]; savePrefs(); }, back = id => { if (gone.delete(id)) note(); };
  const finish = id => { if (!gone.has(id)) return; store.remove(id); if (prefs.last === id) prefs.last = 'sample'; back(id); };
  [...gone].forEach(finish);
  async function fill() { const l = (await store.list()).filter(r => !gone.has(r.id)); if (!l.some(r => r.id === 'sample')) l.push({ id: 'sample', title: 'Aesop’s Fables', author: 'translated by George Fyler Townsend', pages: 12 }); grid.replaceChildren(...l.map(card)); }
  $('shelfbtn').onclick = async () => { await fill(); box.showModal(); }; $('shelfclose').onclick = () => box.close(); box.addEventListener('click', e => { if (e.target === box) box.close(); });
  $('shelfadd').onclick = () => { box.close(); $('file').click(); };
  return { want: back }; // opened again before the undo ran out
}
