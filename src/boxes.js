// Boxes on a page, and small sums about them, shared by everything that reads one.
export const median = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0;
export const area = r => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
export const near = (a, b, d) => a.x0 - d < b.x1 && b.x0 - d < a.x1 && a.y0 - d < b.y1 && b.y0 - d < a.y1;
export const join = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
