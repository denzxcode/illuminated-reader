// Fractions in ordinary documents. A PDF only draws a line with loose letters
// over and under it. A formula on a line of its own is printed as a picture, whole;
// a small fraction inside a sentence is written out, as in (x + 2)/(1 − x).
import { join } from './boxes.js';

const longWords = t => (t.match(/\p{L}{4,}/gu) || []).filter(w => !/^(sinh|cosh|tanh|arc\w+)$/.test(w)).length;
const RAISED = '0123456789+-−=()nixT', UP = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿⁱˣᵀ', LOW = '₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎';

// The line over a square root starts at the sign's upper right corner.
const root = (bar, items) => items.find(t => /√$/.test(t.str) && Math.abs(t.x1 - bar.x0) < t.size * 0.3 && bar.y0 > t.y0 - t.size * 0.5 && bar.y0 < t.y1);

// Ordinary words over and under a line are a heading in a table, or a name to be signed.
// They are a fraction only with a sign of arithmetic among them or right beside the line.
// (Some fonts give the signs of a formula as letters of other scripts: those are not words.)
const wordy = l => l.some(t => !t.st?.x && (t.str.match(/[\p{Script=Latin}\p{Script=Cyrillic}]{3,}|\p{Script=Han}{3,}/gu) || []).some(w => !/^(sin|cos|tan|cot|sec|csc|log|exp|lim|max|min|sup|inf|det|mod|gcd|sinh|cosh|tanh|arc\w+)$/i.test(w)));
const sums = (items, bar, y, size) => items.some(t => !t.fig && Math.abs(t.base - y - size * 0.27) < size * 0.5 && (t.x1 < bar.x0 + 2 && bar.x0 - t.x1 < size * 1.5 && /[=+−×·÷<>≤≥≈∝±(-]$/.test(t.str) || t.x0 > bar.x1 - 2 && t.x0 - bar.x1 < size * 1.5 && /^[=+−×·÷<>≤≥≈∝±)-]/.test(t.str)));

// What stands right over and right under a line: only words no wider than the line.
export function halves(bar, items, bars = []) {
  const w = bar.x1 - bar.x0; if (bar.y1 - bar.y0 > 1.8 || w < 3) return null;
  if (root(bar, items)) return null;
  const y = (bar.y0 + bar.y1) / 2, on = items.filter(t => !t.fig && (t.x0 + t.x1) / 2 > bar.x0 && (t.x0 + t.x1) / 2 < bar.x1 && t.x0 > bar.x0 - t.size * 0.4 && t.x1 < bar.x1 + t.size * 0.4);
  const between = (a, b) => bars.some(o => o !== bar && o.y0 > a + 0.5 && o.y1 < b - 0.5 && o.x0 < bar.x1 && o.x1 > bar.x0);
  const num = on.filter(t => t.y1 < y + t.size * 0.35 && (t.frac ? y - t.y1 < t.size * 0.9 : t.base < y - t.size * 0.17 && y - t.base < t.size * 1.35) && !between(t.frac ? t.y1 : t.base, y));
  const den = on.filter(t => t.y0 > y - t.size * 0.35 && (t.frac ? t.y0 - y < t.size * 0.9 : t.base > y + t.size * 0.5 && t.base - y < t.size * 1.6) && !between(y, t.frac ? t.y0 : t.base - t.size * 0.6));
  if (!num.length || !den.length) return null; const a = num.reduce(join), b = den.reduce(join), size = Math.max(...num.concat(den).map(t => t.size));
  if (w > Math.max(a.x1 - a.x0, b.x1 - b.x0) + size * 1.3 || [num, den].some(l => longWords(l.map(t => t.str).join(' ')) > 2 || l.map(t => t.str).join('').length > 70)) return null;
  if ((wordy(num) || wordy(den)) && !num.concat(den).some(t => /[=+−×÷√]/.test(t.str)) && !sums(items, bar, y, size)) return null;
  return { num, den, size };
}

const script = (t, set) => [...t].every(c => RAISED.indexOf(c) >= 0 && set[RAISED.indexOf(c)]) ? [...t].map(c => [...set][RAISED.indexOf(c)]).join('') : null;
function said(l) {
  const size = Math.max(...l.map(t => t.size)), base = l.find(t => t.size === size).base; let out = '', prev = null, hard = false;
  for (const t of [...l].sort((a, b) => a.x0 - b.x0)) {
    const up = t.size < size * 0.8 && base - t.base > size * 0.15, low = t.size < size * 0.8 && t.base - base > size * 0.08, s = up ? script(t.str, UP) : low ? script(t.str, LOW) : t.str;
    if (s === null || t.hard || t.frac || t.root || t.st?.e || /[√∑∏∫]/.test(t.str)) hard = true; out += (prev && !up && !low && t.x0 - prev.x1 > size * 0.13 ? ' ' : '') + (s ?? (up ? `^(${t.str})` : t.str)); prev = t;
  }
  return { t: out, hard };
}
const wrap = t => /^[\p{L}\p{N}.⁰-⁹ⁿˣ²³¹]+$/u.test(t) ? t : `(${t})`;

export function fractions(items, bars, body) {
  const figs = []; let pool = [...items];
  // What stands under "lim" belongs to it.
  for (const t of items) if (/^(lim|max|min|sup|inf)$/.test(t.str)) {
    const under = pool.filter(o => o !== t && o.size < t.size * 0.85 && o.base > t.base + t.size * 0.3 && o.base < t.base + t.size * 1.1 && o.x1 > t.x0 - t.size && o.x0 < t.x1 + t.size); if (!under.length) continue;
    pool = pool.filter(o => o !== t && !under.includes(o)); pool.push({ ...under.reduce(join, t), base: t.base, size: t.size, str: `${t.str} (${said(under).t})`, st: {}, root: true, hard: true });
  }
  for (const bar of [...bars].sort((a, b) => a.x1 - a.x0 - b.x1 + b.x0)) {
    const sign = root(bar, pool);
    if (sign) {
      const under = pool.filter(t => t !== sign && t.x0 > bar.x0 - 1 && t.x1 < bar.x1 + t.size * 0.3 && (t.y0 + t.y1) / 2 > bar.y0 && t.base < bar.y0 + t.size * (t.frac ? 2.5 : 1.7)); if (!under.length) continue;
      const u = said(under), main = under.find(t => t.size === Math.max(...under.map(o => o.size))), all = [sign, ...under]; pool = pool.filter(t => !all.includes(t));
      pool.push({ ...join(under.reduce(join), { ...bar, x0: sign.x0 }), base: main.base, size: main.size, str: sign.str.slice(0, -1) + '√' + wrap(u.t.replace(/[\s,.;]+$/, '')) + (/[,.;]+$/.exec(u.t)?.[0] || ''), st: {}, root: true, hard: true }); continue;
    }
    const h = halves(bar, pool, bars); if (!h) continue; const parts = [...h.num, ...h.den], n = said(h.num), d = said(h.den);
    const f = { ...join(parts.reduce(join), bar), base: (bar.y0 + bar.y1) / 2 + h.size * 0.27, size: h.size, str: `${wrap(n.t)}/${wrap(d.t)}`, st: {}, frac: true, hard: n.hard || d.hard };
    pool = pool.filter(t => !parts.includes(t)); pool.push(f);
  }
  for (const f of pool.filter(t => t.frac || t.root)) {
    if (!pool.includes(f)) continue;
    // Everything on the same line, as far as it hangs together.
    let r = { ...f }, row = [f], grew = true;
    while (grew) { grew = false; for (const t of pool) if (!row.includes(t) && (Math.abs(t.base - f.base) < body * 0.7 || t.frac && t.y0 < f.base && t.y1 > f.base || t.size < f.size * 0.8 && t.y1 > r.y0 && t.y0 < r.y1 && Math.abs(t.base - f.base) < body) && t.x0 < r.x1 + body * 5 && t.x1 > r.x0 - body * 5) { row.push(t); r = join(r, t); grew = true; } }
    const mark = row.filter(t => !t.frac && !t.root).map(t => t.str).join(' '), hard = row.some(t => t.hard || t.st.e);
    if (longWords(mark) > (hard ? 3 : 1)) continue;
    pool = pool.filter(t => !row.includes(t)); figs.push({ ...r, fig: true, plain: true });
  }
  const inside = (r, t) => { const x = (t.x0 + t.x1) / 2, y = (t.y0 + t.y1) / 2; return x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1; };
  return { items: pool.filter(t => !figs.some(f => inside(f, t))), figs };
}
