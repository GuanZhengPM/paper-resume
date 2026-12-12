// Source slices use UTF-16 offsets (the same units as textarea and DOM ranges).
// A projection is disposable: only its editable spans are ever patched back.
(function (root, build) {
  const api = build();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PaperPlain = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  function styled(raw) {
    const suffix = /\s+\{([^{}\n]+)\}\s*$/.exec(raw);
    const style = {};
    if (suffix) {
      for (const item of suffix[1].trim().split(/\s+/)) {
        const [key, value, extra] = item.split('=');
        if (extra === undefined && key === 'size' && +value >= 8 && +value <= 36) style.size = +value;
        else if (extra === undefined && key === 'align' && ['left', 'center', 'right'].includes(value))
          style.align = value;
        else if (extra === undefined && ['underline', 'rule'].includes(key) && ['on', 'off'].includes(value))
          style[key] = value;
        else return { body: raw, style: {} };
      }
    }
    return { body: suffix ? raw.slice(0, suffix.index) : raw, style };
  }

  // Only consume recognized pairs. Unknown syntax stays visible and editable.
  const wrappers = Symbol('inline formatting');
  const linkRange = Symbol('link range');
  function inline(source, start, stop, column, attrs = {}, depth = 0) {
    const out = [];
    function add(a, b, extra = {}) {
      const text = source.slice(a, b);
      const part = {
        start: a,
        end: b,
        raw: text,
        text,
        column,
        bold: false,
        italic: false,
        underline: false,
        ...attrs,
        ...extra,
      };
      out.push(part);
    }
    // Markdown escapes only ASCII punctuation. Keep each escaped pair as one
    // visible unit so selection and deletion cannot leave a stray backslash.
    const tokens =
      /\\[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]|(!?)\[((?:\\.|[^\]\\])*)\]\(((?:\\.|[^()\\]|\([^()]*\))*)\)|(`+)(.+?)\4(?!`)|(\*{1,3}|\+\+|__|_)((?=\S)(?:\\.|[^\\])+?)\6/g;
    const raw = source.slice(start, stop);
    let at = 0;
    if (depth < 8)
      for (const m of raw.matchAll(tokens)) {
        const a = start + m.index,
          b = a + m[0].length;
        if (m[6] === '++' && /(?:^|[^a-zA-Z])C$/i.test(raw.slice(0, m.index))) continue;
        if (
          m[6]?.startsWith('_') &&
          (/\w/.test(raw[m.index - 1] || '') || /\w/.test(raw[m.index + m[0].length] || ''))
        )
          continue;
        if (m.index > at) add(start + at, a);
        if (m[0].startsWith('\\')) {
          add(a, b, { text: m[0][1] });
        } else if (m[1] === '!') {
          add(a, b, { image: m[3], alt: m[2], text: '' });
        } else if (m[2] !== undefined) {
          out.push(
            ...inline(
              source,
              a + 1,
              a + 1 + m[2].length,
              column,
              { ...attrs, link: m[3], [linkRange]: [a, b] },
              depth + 1
            )
          );
        } else if (m[4]) {
          add(a + m[4].length, b - m[4].length, {
            code: true,
            [wrappers]: [...(attrs[wrappers] || []), [a, b, m[4].length]],
          });
        } else {
          const mark = m[6];
          const next = { ...attrs, [wrappers]: [...(attrs[wrappers] || []), [a, b, mark.length]] };
          if (mark === '++') next.underline = true;
          else {
            if (mark.length >= 2) next.bold = true;
            if (mark.length !== 2) next.italic = true;
          }
          out.push(...inline(source, a + mark.length, b - mark.length, column, next, depth + 1));
        }
        at = m.index + m[0].length;
      }
    if (at < raw.length || !out.length) add(start + at, stop);
    return out;
  }

  function parse(source) {
    if (typeof source !== 'string') throw new TypeError('需要 Markdown 字符串。');
    const lines = [];
    let block = '',
      widths = '',
      fence = '';
    const rows = [];
    for (const m of source.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/g)) {
      rows.push({ start: m.index, end: m.index + m[1].length, raw: m[1], newline: m[2] });
      if (!m[2]) break;
    }
    let close = -1;
    for (const [index, row] of rows.entries()) {
      const { start, end, raw } = row;
      const line = {
        ...row,
        line: index + 1,
        kind: 'paragraph',
        level: 0,
        align: 'left',
        style: {},
        text: '',
        parts: [],
        cells: [],
      };
      const marker = /^\s*(```+|~~~+)/.exec(raw)?.[1];
      if (marker || fence) {
        if (!fence) fence = marker;
        else if (marker?.startsWith(fence)) fence = '';
        line.kind = 'code';
      } else {
        if (index === close) {
          block = '';
          widths = '';
          continue;
        }
        const open = /^::: (center|left|right|keep|row)(?: ([1-9]:[1-9]:[1-9]))?[ \t]*$/.exec(raw);
        if (open && !block) {
          let next = index + 1;
          while (next < rows.length && !/^:::(?:\s|$)/.test(rows[next].raw)) next++;
          if (next < rows.length && /^:::[ \t]*$/.test(rows[next].raw)) {
            close = next;
            block = open[1];
            widths = open[2] || '';
            continue;
          }
        }
        if (/^::: page[ \t]*$/.test(raw)) line.kind = 'page';
        else if (/^::: (?:gap \d+(?:\.\d+)?(?:mm|pt|px)|page-spacing \d+(?:\.\d+)?mm)[ \t]*$/.test(raw))
          line.kind = 'gap';
        else if (/^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(raw)) line.kind = 'rule';
        if (line.kind !== 'paragraph') {
          lines.push(line);
          continue;
        }
        if (block) line.block = block;
        if (['center', 'left', 'right'].includes(block)) line.align = block;
      }

      let left = start;
      const code = line.kind === 'code';
      if (!code) {
        const heading = /^( {0,3})(#{1,6})(?:[ \t]+|$)/.exec(raw);
        const list = /^(\s*)([-+*]|\d+[.)])[ \t]+/.exec(raw);
        if (!raw.trim()) line.kind = 'blank';
        else if (block === 'row') {
          line.kind = 'row';
          if (widths) line.widths = widths;
        } else if (heading) {
          line.kind = 'heading';
          line.level = heading[2].length;
          left += heading[0].length;
        } else if (list) {
          line.kind = 'list';
          line.marker = list[2];
          left += list[0].length;
        }
      }
      // If a title is cleared, keep its style suffix separate from its prefix.
      if (headingOrList(line) && raw.trimEnd().endsWith('}')) {
        const contentEnd = styled(raw).body.length;
        if (contentEnd < left - start) left = Math.min(end, start + contentEnd + 1);
      }
      const breaks = [];
      if (line.kind === 'row') {
        for (const m of raw.matchAll(/ \|\| /g)) breaks.push([start + m.index, 4]);
      } else if (line.level === 3 && raw.includes(' | ')) {
        breaks.push([start + raw.lastIndexOf(' | '), 3]);
      }
      for (const [right, skip] of [...breaks, [end, 0]]) {
        const column = line.cells.length;
        const chunk = source.slice(left, right);
        const { body, style } = code ? { body: chunk, style: {} } : styled(chunk);
        const parts = inline(
          source,
          left,
          left + body.length,
          column,
          code ? { code: true } : { underline: style.underline === 'on' },
          code ? 8 : 0
        );
        if (headingOrList(line) && parts.every((part) => part.image !== undefined)) {
          parts.unshift({ start: left, end: left, text: '', raw: '', column });
        }
        const text = parts.map((p) => p.text).join('');
        line.cells.push({
          start: left,
          end: right,
          bodyEnd: left + body.length,
          raw: chunk,
          parts,
          text,
          style,
          column,
        });
        line.parts.push(...parts);
        line.text += text;
        left = right + skip;
      }
      if (line.kind !== 'row') {
        line.style = line.cells.at(-1).style;
        if (line.style.align) line.align = line.style.align;
      }
      if (line.kind === 'paragraph' && line.parts.some((p) => p.image) && !line.text.trim())
        line.kind = 'image';
      lines.push(line);
    }
    return lines;
  }

  function headingOrList(line) {
    return line.kind === 'heading' || line.kind === 'list';
  }

  function runs(target) {
    return (target.parts || [target]).filter((part) => part.image === undefined);
  }

  function sourceOffset(part, index) {
    return index === part.text.length ? part.end : part.start + index;
  }

  function offset(target, position, side = 'right') {
    if (!Number.isInteger(position) || position < 0 || position > target.text.length)
      throw new RangeError('文字选区超出范围。');
    const parts = runs(target);
    let rest = position;
    for (const p of parts) {
      if (rest < p.text.length || (rest === p.text.length && side === 'left')) return sourceOffset(p, rest);
      rest -= p.text.length;
    }
    return parts.at(-1)?.end ?? target.start;
  }

  // Keep delimiters, links, image tags, tabs, line styles and newline bytes intact.
  function replace(source, target, next) {
    if (typeof next !== 'string' || /[\r\n]/.test(next)) throw new Error('请逐行编辑。');
    if (source.slice(target.start, target.end) !== target.raw) throw new Error('原文已更新，请重新选择。');
    const prev = target.text;
    if (prev === next) return source;
    const parts = runs(target);
    if (!parts.length) throw new Error('请在源码中修改此排版标记。');
    let a = 0,
      b = prev.length,
      c = next.length;
    while (a < b && a < c && prev[a] === next[a]) a++;
    while (b > a && c > a && prev[b - 1] === next[c - 1]) {
      b--;
      c--;
    }
    const insert = next.slice(a, c);
    if (a === b) {
      const index = offset(target, a, a === 0 ? 'right' : 'left');
      return source.slice(0, index) + insert + source.slice(index);
    }
    const edits = [];
    const emptied = new Set();
    let cursor = 0;
    for (const p of parts) {
      const lo = Math.max(0, a - cursor),
        hi = Math.min(p.text.length, b - cursor);
      if (lo < hi) {
        edits.push({
          start: sourceOffset(p, lo),
          end: sourceOffset(p, hi),
          column: p.column,
          text: edits.length ? '' : insert,
        });
        if (lo === 0 && hi === p.text.length && !edits.at(-1).text) {
          for (const group of p[wrappers] || []) emptied.add(group);
        }
      }
      cursor += p.text.length;
    }
    if (edits[0].column !== edits.at(-1).column) throw new Error('请逐列编辑，保留分栏。');
    // A wholly deleted bold span must not turn into a Markdown rule (****).
    // Only remove the two now-empty formatting tokens, never link targets or images.
    for (const [first, last, n] of emptied) {
      const start = first + n,
        end = last - n;
      const removed = edits
        .filter((e) => e.start >= start && e.end <= end && !e.text)
        .reduce((length, e) => length + e.end - e.start, 0);
      if (removed === end - start)
        edits.push({ start: first, end: start, text: '' }, { start: end, end: last, text: '' });
    }
    edits.sort((x, y) => x.start - y.start);
    return edits.reduceRight((md, e) => md.slice(0, e.start) + e.text + md.slice(e.end), source);
  }

  function replaceCell(source, line, cell, text) {
    const next = replace(source, cell, text);
    if (line.kind === 'heading' && !text && line.cells.length === 1) {
      const rest = next.slice(cell.start, line.end + next.length - source.length);
      // Only discard a bare heading prefix. Links, images and line styles are hidden in the field.
      if (!rest.trim()) return source.slice(0, line.start) + source.slice(line.end);
    }
    return next;
  }

  // At a boundary prefer the outside of an inline run. Inside a styled run, close
  // formatting on the left and reopen on the right, never duplicate hidden assets.
  function cut(source, cell, index) {
    const end = cell.bodyEnd ?? cell.end;
    if (index === cell.text.length) return { at: end, open: '', close: '' };
    let at = offset(cell, index);
    const part = cell.parts.find((p) => p.start <= at && at < p.end && p.image === undefined);
    const bounds = [...(part?.[wrappers] || [])];
    if (part?.[linkRange]) bounds.push([...part[linkRange], 1]);
    bounds.sort((a, b) => b[0] - a[0]);
    let open = '',
      close = '';
    for (const [start, stop, n] of bounds) {
      if (at === start + n) {
        at = start;
        continue;
      }
      if (at <= start || at >= stop) continue;
      open = source.slice(start, start + n) + open;
      close += source.slice(stop - n, stop);
    }
    return { at, open, close };
  }

  // Multi-line insertions must work from the current visible selection, not a
  // possibly stale selection on the hidden textarea.
  function multiline(source, line, start, end, text) {
    if (line.cells.length !== 1 || line.block === 'row') throw new Error('请在普通段落插入多行内容。');
    const cell = line.cells[0];
    if (source.slice(line.start, line.end) !== line.raw) throw new Error('原文已更新，请重新选择。');
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end < start ||
      end > cell.text.length
    )
      throw new Error('请在同一行内选择文字。');
    const a = cut(source, cell, start),
      b = cut(source, cell, end);
    for (const part of cell.parts) {
      const range = part.image !== undefined ? [part.start, part.end] : part[linkRange];
      if (range && a.at < range[1] && b.at > range[0])
        throw new Error('请在链接或图片之外换行，或切换到 Markdown 编辑。');
    }
    const bodyEnd = cell.bodyEnd ?? cell.end;
    const style = source.slice(bodyEnd, cell.end);
    const split = text.indexOf('\n');
    if (split < 0) throw new Error('请传入包含换行的文字。');
    const keepLeft = start > 0 || split > 0;
    // Keep ordinary spaces outside the new delimiters: **foo ** is not strong text.
    const head = source.slice(0, a.at),
      tail = source.slice(b.at, bodyEnd);
    const prefix = a.close ? head.replace(/([^\S\r\n]*)$/u, (_, spaces) => a.close + spaces) : head;
    const suffix = b.open ? tail.replace(/^([^\S\r\n]*)/u, (_, spaces) => spaces + b.open) : tail;
    const left = prefix + text.slice(0, split) + (keepLeft ? style : '') + text.slice(split);
    const right = suffix + (keepLeft ? '' : style) + source.slice(cell.end);
    return { value: left + right, caret: left.length + (suffix.startsWith(b.open) ? b.open.length : 0) };
  }

  return { parse, replace, replaceCell, multiline, offset };
});
