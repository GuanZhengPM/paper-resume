'use strict';

// One Markdown document, two editing surfaces. No HTML is serialized into a resume.
window.createVisualEditor = function createVisualEditor(source, onSelection, notify) {
  const view = document.getElementById('visual-editor');
  const mode = document.getElementById('source-toggle');
  const { parse, offset, replaceCell, multiline } = PaperPlain;
  const undo = [],
    redo = [];
  let sourceText,
    lines = [],
    fields = [],
    composing = false,
    inside = false,
    lastTyped = null;
  const active = () => !view.hidden;
  function currentField(node = document.activeElement) {
    const field = (node?.nodeType === 3 ? node.parentElement : node)?.closest('[data-field]');
    return field && view.contains(field) ? field : null;
  }
  function selectionIn(field) {
    const s = window.getSelection();
    if (!s.rangeCount || !field.contains(s.anchorNode) || !field.contains(s.focusNode)) return null;
    const range = s.getRangeAt(0);
    function count(node, at) {
      const before = document.createRange();
      before.selectNodeContents(field);
      before.setEnd(node, at);
      return before.toString().length;
    }
    return [count(range.startContainer, range.startOffset), count(range.endContainer, range.endOffset)];
  }
  function syncSelection() {
    if (inside || composing || !active()) return;
    const f = currentField(window.getSelection()?.anchorNode);
    if (!f) return;
    const pos = selectionIn(f);
    if (!pos || pos[1] > f.cell.text.length || f.textContent !== f.cell.text) return;
    const a = offset(f.cell, pos[0]);
    const b = pos[0] === pos[1] ? a : offset(f.cell, pos[1], 'left');
    if (source.selectionStart !== a || source.selectionEnd !== b) {
      source.setSelectionRange(a, b);
      onSelection();
    }
  }
  document.addEventListener('selectionchange', syncSelection);

  function visibleIndex(cell, at) {
    let n = 0;
    for (const p of cell.parts) {
      if (at <= p.start) break;
      n += Math.min(p.text.length, at - p.start);
    }
    return n;
  }
  function point(f, n) {
    const it = document.createTreeWalker(f, NodeFilter.SHOW_TEXT);
    for (let node = it.nextNode(); node; node = it.nextNode()) {
      if (n <= node.length) return [node, n];
      n -= node.length;
    }
    return [f, f.childNodes.length];
  }
  function focusField(f, a, b = a, center = false) {
    if (!f || source.disabled) return;
    f.focus({ preventScroll: true });
    const s = window.getSelection(),
      r = document.createRange();
    r.setStart(...point(f, a));
    r.setEnd(...point(f, b));
    s.removeAllRanges();
    s.addRange(r);
    const rect = f.getBoundingClientRect(),
      frame = view.getBoundingClientRect();
    if (center || rect.top < frame.top || rect.bottom > frame.bottom)
      view.scrollTop +=
        rect.top - frame.top - (center ? frame.height / 3 : Math.max(10, (frame.height - rect.height) / 2));
    syncSelection();
  }
  function cellAt(start) {
    return (
      fields.find((f) => start >= f.line.start && start <= f.line.end && start <= f.cell.end) ||
      fields.find((f) => f.cell.start >= start) ||
      fields.at(-1)
    );
  }
  function focusAt(start = source.selectionStart, end = source.selectionEnd, center = false) {
    if (!active()) {
      source.focus({ preventScroll: true });
      source.setSelectionRange(start, end);
      if (center) {
        const measure = document.createElement('div'),
          css = getComputedStyle(source);
        measure.style.cssText =
          'position:absolute;left:-30000px;white-space:pre-wrap;overflow-wrap:break-word;visibility:hidden';
        for (const key of ['font', 'lineHeight', 'width', 'padding', 'tabSize'])
          measure.style[key] = css[key];
        measure.textContent = source.value.slice(0, start) + '\u200b';
        document.body.append(measure);
        source.scrollTop = measure.offsetHeight - source.clientHeight / 2;
        measure.remove();
      }
      return;
    }
    const f = cellAt(start);
    if (!f) return;
    const a = visibleIndex(f.cell, start),
      b = visibleIndex(f.cell, end);
    focusField(f, a, b, center);
    if (center) {
      view.querySelector('.located')?.classList.remove('located');
      f.classList.add('located');
      setTimeout(() => f.classList.remove('located'), 1300);
    }
  }
  function fieldNode(line, cell) {
    const f = document.createElement('div');
    f.className = 'edit-field';
    f.cell = cell;
    f.line = line;
    f.dataset.field = fields.length;
    f.contentEditable = 'plaintext-only';
    f.setAttribute('role', 'textbox');
    f.setAttribute(
      'aria-label',
      line.level === 1
        ? '姓名'
        : line.level === 2
          ? '章节标题'
          : cell.column > 0 && line.level === 3
            ? '日期'
            : '简历正文第' + line.line + '行' + (line.cells.length > 1 ? '第' + (cell.column + 1) + '列' : '')
    );
    f.style.textAlign =
      cell.style.align ||
      (cell.column === 0 ? line.align : cell.column === line.cells.length - 1 ? 'right' : 'center');
    for (const p of cell.parts) {
      if (p.image) continue;
      const chunk = document.createElement('span');
      if (p.bold) chunk.style.fontWeight = '650';
      if (p.italic) chunk.style.fontStyle = 'italic';
      if (p.underline || p.link) chunk.style.textDecoration = 'underline';
      if (p.link) {
        chunk.className = 'edit-link';
        chunk.title = p.link;
      }
      chunk.textContent = p.text;
      f.append(chunk);
    }
    fields.push(f);
    return f;
  }

  function rebuild(projection) {
    const scroll = view.scrollTop;
    sourceText = source.value;
    lines = projection || parse(sourceText);
    fields = [];
    const frag = document.createDocumentFragment();
    for (const [index, line] of lines.entries()) {
      const row = document.createElement('div');
      row.className = 'edit-row';
      row.dataset.kind = line.kind;
      row.dataset.level = line.level;
      row.dataset.line = line.line;
      if (line.marker) row.dataset.marker = /^[-*+]$/.test(line.marker) ? '•' : line.marker;
      if (line.block === 'center') row.classList.add('centered');
      const heading = lines[index - 1];
      if (
        line.kind === 'blank' &&
        heading?.level === 2 &&
        (!lines[index + 1] || lines[index + 1].kind === 'blank' || lines[index + 1].level === 2)
      ) {
        const hint = {
          工作经历: '公司、职位、时间和工作成果',
          教育经历: '学校、专业和就读时间',
          专业技能: '填写你擅长的技能',
        };
        row.dataset.placeholder = hint[heading.text] || '在这里填写内容';
      }
      if (line.kind === 'image') row.textContent = line.parts.find((p) => p.image)?.alt || '图片';
      else if (line.kind === 'page') row.textContent = '分页';
      else for (const cell of line.cells) row.append(fieldNode(line, cell));
      frag.append(row);
    }
    if (!fields.length) {
      const at = source.value.length;
      const cell = { start: at, end: at, text: '', raw: '', parts: [{ text: '', start: at, end: at }] };
      frag.append(
        fieldNode(
          { start: at, end: at, kind: 'blank', line: lines.length + 1, align: 'left', cells: [cell] },
          cell
        )
      );
    }
    view.replaceChildren(frag);
    view.scrollTop = scroll;
  }
  // Let the browser keep its editing host and native caret on ordinary keystrokes.
  // All subsequent fields still need the new source offsets.
  function retainFields(projection, index) {
    const field = fields[index];
    if (!field || field !== document.activeElement || !projection || projection.length !== lines.length)
      return false;
    const next = projection.find((line) => line.start === field.line.start);
    const cell = next?.cells[field.cell.column];
    if (!cell || field.textContent !== cell.text || cell.parts.length !== field.cell.parts.length)
      return false;
    if (
      cell.parts.some((part, i) => {
        const old = field.cell.parts[i];
        return (
          old.bold !== part.bold ||
          old.underline !== part.underline ||
          old.italic !== part.italic ||
          old.link !== part.link ||
          old.image !== part.image ||
          (cell.parts.length > 1 && field.childNodes[i]?.textContent !== part.text)
        );
      })
    )
      return false;
    if (
      projection.some((line, i) => {
        const old = lines[i];
        return (
          line.kind !== old.kind ||
          line.level !== old.level ||
          line.marker !== old.marker ||
          line.align !== old.align ||
          line.block !== old.block ||
          line.cells.length !== old.cells.length ||
          (line !== next && line.raw !== old.raw)
        );
      })
    )
      return false;
    let i = 0;
    for (const line of projection) {
      if (line.kind === 'image') continue;
      for (const cell of line.cells) {
        fields[i].line = line;
        fields[i++].cell = cell;
      }
    }
    lines = projection;
    sourceText = source.value;
    return true;
  }
  const snapshot = () => ({ value: source.value, start: source.selectionStart, end: source.selectionEnd });
  function commit(value, start, end = start, typing = null, record = true, projection = null) {
    if (source.disabled || source.readOnly) return;
    let retained = false;
    if (value !== source.value) {
      if (record) {
        if (typing === null || typing !== lastTyped?.index || Date.now() - lastTyped.time > 700) {
          undo.push(snapshot());
          if (undo.length > 100) undo.shift();
        }
        redo.length = 0;
      }
      lastTyped = typing === null ? null : { index: typing, time: Date.now() };
      inside = true;
      try {
        source.value = value;
        source.setSelectionRange(start, end);
        source.dispatchEvent(new Event('input'));
        retained = typing !== null && retainFields(projection, typing);
        if (!retained) rebuild(projection);
      } finally {
        inside = false;
      }
    }
    if (!retained) focusAt(start, end);
    onSelection();
  }
  function history(from, to) {
    if (!from.length || source.disabled) return;
    const previous = from.pop();
    to.push(snapshot());
    commit(previous.value, previous.start, previous.end, null, false);
  }
  function apply(plan) {
    const value = source.value.slice(0, plan.start) + plan.text + source.value.slice(plan.end);
    commit(value, plan.selectStart, plan.selectEnd);
  }
  function reset() {
    lastTyped = null;
    undo.length = redo.length = 0;
    composing = false;
    if (active()) rebuild();
  }
  function refresh() {
    if (!inside && source.value !== sourceText) reset();
  }
  function readChange(f) {
    if (!f || !active() || composing || !f.isConnected) return;
    const cell = f.cell;
    const plain = f.textContent.replace(/\u00a0/g, ' ');
    if (cell.text === plain) return;
    const caret = selectionIn(f)?.[0] ?? plain.length;
    try {
      const next = replaceCell(source.value, f.line, cell, plain);
      const projection = parse(next);
      const parsed = projection.find((l) => l.start === f.line.start)?.cells[cell.column];
      const pos = parsed ? offset(parsed, Math.min(caret, parsed.text.length), 'left') : f.line.start;
      commit(next, pos, pos, Number(f.dataset.field), true, projection);
    } catch (error) {
      rebuild();
      focusAt(cell.start, cell.start);
      notify(error.message);
    }
  }
  view.addEventListener('compositionstart', () => {
    composing = true;
  });
  view.addEventListener('compositionend', (e) => {
    composing = false;
    readChange(currentField(e.target));
  });
  view.addEventListener('input', (e) => {
    if (!e.isComposing) readChange(currentField(e.target));
  });
  function lineSelection(f) {
    const pos = selectionIn(f);
    if (!pos || source.value !== sourceText || f.textContent !== f.cell.text) {
      notify('请在同一行内选择文字，或切换到 Markdown 编辑。');
      return null;
    }
    syncSelection();
    return pos;
  }
  function insertLines(line, pos, text) {
    try {
      const { value, caret } = multiline(source.value, line, pos[0], pos[1], text);
      PaperCore.validateMarkdown(value);
      commit(value, caret);
    } catch (error) {
      notify(error.message);
    }
  }
  view.addEventListener('beforeinput', (e) => {
    if (e.isComposing || composing) return;
    const f = currentField(e.target);
    if (!f || source.disabled) {
      e.preventDefault();
      return;
    }
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
      e.preventDefault();
      e.inputType === 'historyUndo' ? history(undo, redo) : history(redo, undo);
      return;
    }
    if (!['insertParagraph', 'insertLineBreak'].includes(e.inputType)) return;
    e.preventDefault();
    const pos = lineSelection(f);
    if (!pos) return;
    const { line, cell } = f;
    if (line.kind === 'list' && !cell.raw) {
      commit(source.value.slice(0, line.start) + source.value.slice(line.end), line.start);
      return;
    }
    if (line.cells.length > 1 || line.level > 0) {
      let at = line.end;
      if (line.block === 'row') {
        const closer = /\n:::[ \t]*(?=\n|$)/.exec(source.value.slice(at));
        if (closer) at += closer.index + closer[0].length;
      }
      commit(source.value.slice(0, at) + '\n' + source.value.slice(at), at + 1);
    } else {
      const item = line.kind === 'list' ? '- ' : '';
      insertLines(line, pos, '\n' + item);
    }
  });
  view.addEventListener('paste', (e) => {
    const f = currentField(e.target);
    if (!f) return;
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    if (!text.includes('\n')) return;
    e.preventDefault();
    if (composing || source.disabled || source.readOnly) return;
    const pos = lineSelection(f);
    if (pos) insertLines(f.line, pos, text);
  });
  view.addEventListener('keydown', (e) => {
    if (composing || e.isComposing || !active()) return;
    const f = currentField(e.target);
    if (!f) return;
    syncSelection();
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? history(redo, undo) : history(undo, redo);
      return;
    }
    if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const pos = selectionIn(f);
    if (!pos || pos[0] !== pos[1]) return;
    const left = pos[0] === 0,
      right = pos[0] === f.cell.text.length;
    const prev = fields[Number(f.dataset.field) - 1],
      next = fields[Number(f.dataset.field) + 1];
    if (left && prev && ['ArrowUp', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      focusField(prev, prev.cell.text.length);
    } else if (right && next && ['ArrowDown', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      focusField(next, 0);
    } else if ((left && e.key === 'Backspace' && prev) || (right && e.key === 'Delete' && next)) {
      e.preventDefault();
      const first = e.key === 'Backspace' ? prev : f,
        second = e.key === 'Backspace' ? f : next;
      if (
        first.line.end + 1 === second.line.start &&
        first.line.cells.length === 1 &&
        second.line.cells.length === 1
      ) {
        const a = first.line.kind === 'blank' ? first.line.start : first.line.end;
        const b = first.line.kind === 'blank' ? second.line.start : second.cell.start;
        commit(source.value.slice(0, a) + source.value.slice(b), a);
      } else
        focusField(
          e.key === 'Backspace' ? first : second,
          e.key === 'Backspace' ? first.cell.text.length : 0
        );
    }
  });
  function modeLabel() {
    mode.title = view.hidden ? '返回正文' : '切换到 Markdown';
    mode.setAttribute('aria-label', mode.title);
    mode.setAttribute('aria-pressed', String(view.hidden));
  }
  mode.onclick = () => {
    syncSelection();
    const { start, end } = snapshot();
    view.hidden = !view.hidden;
    source.hidden = !view.hidden;
    modeLabel();
    // Switching views without editing should not lose undo/redo or the selection.
    if (source.value !== sourceText) reset();
    else if (active()) rebuild();
    mode.dispatchEvent(new Event('viewchange'));
    focusAt(start, end, true);
  };
  function jump(start, end) {
    if (source.disabled) return;
    if (!active()) {
      focusAt(start, end, true);
      return;
    }
    const f = cellAt(start);
    if (f) focusAt(f.cell.start, f.line.level === 1 ? f.cell.end : f.cell.start, true);
  }
  function open() {
    view.hidden = false;
    source.hidden = true;
    modeLabel();
    reset();
    view.scrollTop = 0;
  }
  return {
    active,
    isComposing: () => composing,
    open,
    refresh,
    reset,
    apply,
    jump,
    syncSelection,
    focusAt,
    undo: () => history(undo, redo),
    scroller: () => (active() ? view : source),
    setBusy: (value) => {
      view.inert = value;
      mode.disabled = value;
    },
    shortcut: (handler) => view.addEventListener('keydown', handler),
  };
};
