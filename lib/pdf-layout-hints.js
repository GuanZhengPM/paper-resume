'use strict';

// Positioned text and paths use the same PDF coordinate system. Some PDF writers
// draw list markers as tiny filled shapes rather than including them as glyphs.
async function vectorBullets(page, pdfjs, rows) {
  const { OPS, Util } = pdfjs;
  const { fnArray, argsArray } = await page.getOperatorList();
  const stack = [];
  let matrix = [1, 0, 0, 1, 0, 0];
  const hits = new Map();
  for (let index = 0; index < fnArray.length; index++) {
    const fn = fnArray[index],
      args = argsArray[index];
    if (fn === OPS.save || fn === OPS.paintFormXObjectBegin) {
      stack.push(matrix);
      if (fn === OPS.paintFormXObjectBegin && args[0]) matrix = Util.transform(matrix, args[0]);
    } else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) {
      matrix = stack.pop() || matrix;
    } else if (fn === OPS.transform) {
      matrix = Util.transform(matrix, args);
    } else if (fn === OPS.constructPath && [OPS.fill, OPS.eoFill, OPS.fillStroke].includes(args[0])) {
      const bounds = args[2];
      if (!bounds || Math.abs(matrix[1]) + Math.abs(matrix[2]) > 0.001) continue;
      const [left, bottom, right, top] = bounds;
      const width = Math.abs(matrix[0] * (right - left));
      const height = Math.abs(matrix[3] * (top - bottom));
      if (width < 0.8 || width > 8 || Math.abs(width - height) > width * 0.2) continue;
      const x = (matrix[0] * (left + right)) / 2 + matrix[4];
      const y = (matrix[3] * (bottom + top)) / 2 + matrix[5];
      // Rows are sorted top to bottom. Only examine baselines just below the dot.
      let lo = 0,
        hi = rows.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (rows[mid].y > y) lo = mid + 1;
        else hi = mid;
      }
      const row = rows[lo];
      if (!row) continue;
      const first = row.items[0],
        em = first.height;
      const dx = (first.transform[4] - x) / em;
      const dy = (y - row.y) / em;
      if (!(width >= em * 0.12 && width <= em * 0.55 && dx > 0.34 && dx < 2 && dy > 0.1 && dy < 0.64))
        continue;
      // Require repeated, aligned markers. An isolated decorative icon is not a list.
      const column = Math.round(x);
      if (!hits.has(column)) hits.set(column, new Set());
      hits.get(column).add(lo);
    }
  }
  return [...hits.values()].filter((group) => group.size >= 2).flatMap((group) => [...group]);
}

// Weight by visible characters so short headings, page numbers and unusually
// fragmented font runs don't dominate the estimate of the source's body size.
function bodySize(items, userUnit = 1) {
  const sizes = new Map();
  let count = 0;
  for (const item of items) {
    const pt = Math.round(item.height * userUnit * 10) / 10;
    if (!(pt > 0)) continue;
    const weight = item.str.replace(/\s/g, '').length;
    sizes.set(pt, (sizes.get(pt) || 0) + weight);
    count += weight;
  }
  for (const [pt, weight] of [...sizes].sort(([a], [b]) => a - b)) {
    count -= 2 * weight;
    if (count <= 0) return pt;
  }
}
module.exports = { vectorBullets, bodySize };
