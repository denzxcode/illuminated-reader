// The shelf: PDFs, places and marks, kept in this browser and nowhere else.
let db;
const open = () => db ??= new Promise((ok, no) => {
  const r = indexedDB.open('book-reader', 1); r.onerror = () => no(r.error);
  r.onupgradeneeded = () => { r.result.createObjectStore('books', { keyPath: 'id' }); r.result.createObjectStore('files'); }; r.onsuccess = () => ok(r.result);
});
// Private windows can refuse storage, so every call may come back empty-handed.
const run = async (names, mode, f) => { try { const d = await open(); return await new Promise((ok, no) => { const t = d.transaction(names, mode), r = f(t); t.oncomplete = () => ok(r?.result ?? true); t.onerror = t.onabort = () => no(t.error); }); } catch (e) { console.info('Shelf unavailable:', e?.message || e); return null; } };
export const store = {
  list: async () => { const l = await run(['books'], 'readonly', t => t.objectStore('books').getAll()); return Array.isArray(l) ? l.sort((a, b) => b.at - a.at) : []; },
  get: async id => { const r = await run(['books'], 'readonly', t => t.objectStore('books').get(id)); return r?.id ? r : null; },
  put: rec => run(['books'], 'readwrite', t => { t.objectStore('books').put(rec); }),
  file: async id => { const r = await run(['files'], 'readonly', t => t.objectStore('files').get(id)); return r?.byteLength ? r : null; },
  keep: (id, data) => run(['files'], 'readwrite', t => { t.objectStore('files').put(data, id); }),
  remove: id => run(['books', 'files'], 'readwrite', t => { t.objectStore('books').delete(id); t.objectStore('files').delete(id); }),
};
export async function idOf(data) {
  if (crypto.subtle) return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
  let h = 5381; for (let i = 0; i < data.length; i += 7) h = (h * 33 ^ data[i]) >>> 0; return 'h' + h.toString(16) + data.length.toString(16);
}
const KEY = 'book-reader';
export const prefs = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
export const savePrefs = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* storage switched off */ } };
