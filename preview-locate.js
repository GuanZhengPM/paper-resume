'use strict';

// Chrome's PDF text layer can expose the radical instead of the corresponding
// Han character. Keep offsets in the original Markdown, never in this key.
const PaperLocate = (() => {
  const variants = Object.fromEntries(
    Array.from('⺓⻁⻈⻑⻣⺠⻆⻘戶⻅⻉⻋⻓⻔⻚⻛⻜⻝⻢⻥⻦⻨⻩⻬⻰', (c, i) => [c, '幺虎讠長骨民角青户见贝车长门页风飞食马鱼鸟麦黄齐龙'[i]])
  );
  const key = (text) =>
    text
      .normalize('NFKC')
      .replace(/[戶\u2e80-\u2eff]/g, (c) => variants[c] || c)
      .replace(/[^\p{L}\p{N}]/gu, '');

  function create(markdown) {
    let flat = '',
      start = 0,
      cursor = 0,
      lineIndex = 0,
      aligned = true;
    const lines = [];
    for (const raw of markdown.split('\n')) {
      // Ignore layout directives, image URLs and link destinations.
      const text = /^\s*:::/.test(raw)
        ? ''
        : key(
            raw
              .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
              .replace(/\[([^\]]*)\]\([^)]+\)/g, '$1')
              .replace(/\{(?:align|size|rule|underline)=[^}]*\}/g, '')
          );
      if (text) lines.push({ start, end: start + raw.replace(/\r$/, '').length, at: flat.length, text });
      flat += text;
      start += raw.length + 1;
    }

    // A visual row may be one wrapped fragment of a Markdown line. Consume
    // fragments in reading order even across pages, so duplicate entries map
    // to their own occurrence. After a gap, require an unambiguous anchor.
    function match(text) {
      const at = flat.indexOf(text, cursor);
      const contiguous = aligned && at === cursor;
      aligned = false;
      if (at < 0 || (!contiguous && flat.lastIndexOf(text) !== at)) return;
      let index = lineIndex;
      while (lines[index + 1] && lines[index + 1].at <= at) index++;
      const line = lines[index];
      if (!line || at + text.length > line.at + line.text.length) return;
      if (!contiguous && text.length < 2 && line.text !== text) return;
      lineIndex = index;
      aligned = true;
      cursor = at + text.length;
      return line;
    }

    function install(surface, items, viewport, onLocate) {
      if (viewport.rotation) {
        aligned = false;
        return;
      }
      const rows = [];
      const parts = items
        .filter(
          (i) =>
            i.str?.trim() && i.width > 0 && i.height > 0 && i.transform && !i.transform[1] && !i.transform[2]
        )
        .map((i) => ({
          x: i.transform[4],
          y: viewport.height - i.transform[5],
          width: i.width,
          h: i.height,
          str: i.str,
        }))
        .sort((a, b) => a.y - b.y);
      for (const part of parts) {
        let row = rows.at(-1);
        if (!row || part.y - row.y > Math.min(row.h, part.h) * 0.23) {
          row = { y: part.y, h: part.h, parts: [] };
          rows.push(row);
        }
        row.parts.push(part);
      }

      const targets = [];
      for (const row of rows) {
        row.parts.sort((a, b) => a.x - b.x);
        const text = key(row.parts.map((p) => p.str).join(''));
        if (!text) continue;
        const line = match(text);
        if (!line) continue;
        // Leave whitespace (especially the gap before dates) non-interactive.
        let box;
        for (const p of row.parts) {
          if (!box || p.x - box.right > p.h * 0.55) {
            box = { left: p.x, right: p.x, top: p.y, bottom: p.y, line };
            targets.push(box);
          }
          box.right = Math.max(box.right, p.x + p.width);
          box.top = Math.min(box.top, p.y - 0.86 * p.h);
          box.bottom = Math.max(box.bottom, p.y + 0.2 * p.h);
        }
      }
      if (!targets.length) return;
      const canvas = surface.querySelector('canvas');
      const marker = surface.ownerDocument.createElement('span');
      marker.className = 'pdf-locate';
      marker.hidden = true;
      surface.append(marker);
      function hit(event) {
        if (
          event.target !== canvas ||
          event.buttons ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.shiftKey
        )
          return;
        const rect = canvas.getBoundingClientRect();
        const x = ((event.clientX - rect.left) * viewport.width) / rect.width;
        const y = ((event.clientY - rect.top) * viewport.height) / rect.height;
        return targets.find((t) => x >= t.left && x < t.right && y >= t.top && y < t.bottom);
      }
      let active;
      function show(box) {
        if (box === active) return;
        active = box;
        marker.hidden = !box;
        if (!box) return;
        marker.style.left = (box.left / viewport.width) * 100 + '%';
        marker.style.top = (box.top / viewport.height) * 100 + '%';
        marker.style.width = ((box.right - box.left) / viewport.width) * 100 + '%';
        marker.style.height = ((box.bottom - box.top) / viewport.height) * 100 + '%';
      }
      surface.addEventListener('pointermove', (event) =>
        show(event.pointerType === 'touch' ? null : hit(event))
      );
      surface.addEventListener('pointerleave', () => show(null));
      surface.addEventListener('click', (event) => {
        const box = hit(event);
        if (box && event.button === 0) onLocate(box.line.start, box.line.end);
      });
    }
    return { install };
  }
  return { create };
})();
if (typeof module !== 'undefined') module.exports = PaperLocate;
else window.PaperLocate = PaperLocate;
