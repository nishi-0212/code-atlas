/* Squarified treemap: fills a rectangle with blocks whose areas match their values, keeping them close to square. */
export type Tile<T> = T & { x: number; y: number; w: number; h: number };
export function treemap<T extends { v: number }>(input: T[], x: number, y: number, w: number, h: number): Tile<T>[] {
  const out: Tile<T>[] = [], items = [...input].sort((a, b) => b.v - a.v);
  let left = items.reduce((s, i) => s + i.v, 0), at = 0;
  while (at < items.length && w > 0 && h > 0) {
    const side = Math.min(w, h), scale = (w * h) / left, row: T[] = [];
    let sum = 0, worst = Infinity;
    while (at < items.length) {
      const v = items[at]!.v, s = sum + v, hi = row.length ? row[0]!.v : v, area = side * side, next = Math.max((area * hi) / (s * s * scale), (s * s * scale) / (area * v));
      if (next > worst) break;
      worst = next; row.push(items[at++]!); sum = s;
    }
    const thick = (sum * scale) / side;
    let o = 0;
    for (const r of row) { const len = (r.v / sum) * side; out.push({ ...r, ...(w >= h ? { x, y: y + o, w: thick, h: len } : { x: x + o, y, w: len, h: thick }) }); o += len; }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    left -= sum;
  }
  return out;
}
