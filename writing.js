'use strict';

// Operate on the real textarea. Both the sample and saved resumes use the same commands.
window.PaperWriting = function createWritingTools(editor, visual) {
  const el = (id) => document.getElementById(id);
  const shelf = el('format-shelf');
  const toggle = el('syntax-open');
  const status = el('format-feedback');
  const undo = el('undo-format');
  const help = el('format-help');
  const labels = [
    ['name', '姓名'],
    ['section', '章节标题'],
    ['entry', '经历与日期'],
    ['bullet', '列表要点'],
    ['center', '居中'],
    ['columns', '两栏'],
    ['three', '三栏'],
    ['page', '另起一页'],
  ];
  let lastEdit;
  function clearUndo() {
    lastEdit = null;
    undo.hidden = true;
    status.textContent = '';
  }
  editor.addEventListener('input', clearUndo);
  el('source-toggle').addEventListener('viewchange', clearUndo);

  // insertText records a single native undo operation in Chrome and Edge.
  // Keep a guarded one-step undo for hosts that only support setRangeText.
  function replace(plan, label) {
    if (editor.disabled || editor.readOnly) return;
    closeFormats(false);
    if (visual.active()) {
      visual.apply(plan);
      status.textContent = label;
      undo.hidden = false;
      return;
    }
    const before = editor.value;
    const selection = [editor.selectionStart, editor.selectionEnd];
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(plan.start, plan.end);
    const native = document.execCommand?.('insertText', false, plan.text);
    if (!native && editor.value === before) {
      editor.setRangeText(plan.text, plan.start, plan.end, 'end');
      editor.dispatchEvent(new Event('input'));
    }
    editor.setSelectionRange(plan.selectStart, plan.selectEnd);
    if (before === editor.value) return;
    lastEdit = { before, selection, after: editor.value, native };
    status.textContent = label;
    undo.hidden = false;
  }
  undo.onclick = () => {
    if (editor.disabled || editor.readOnly) return;
    if (visual.active()) {
      visual.undo();
      clearUndo();
      return;
    }
    const change = lastEdit;
    if (!change || change.after !== editor.value) return clearUndo();
    editor.focus({ preventScroll: true });
    if (change.native) document.execCommand('undo');
    if (editor.value !== change.before) {
      editor.value = change.before;
      editor.dispatchEvent(new Event('input'));
    }
    editor.setSelectionRange(...change.selection);
    clearUndo();
  };
  editor.addEventListener('keydown', (event) => {
    if (!lastEdit || event.isComposing || event.shiftKey || event.altKey) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      undo.click();
    }
  });

  function closeFormats(focus = true) {
    if (shelf.hidden) return false;
    shelf.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (focus) visual.focusAt();
    return true;
  }
  document.addEventListener('pointerdown', (e) => {
    if (!shelf.hidden && !shelf.contains(e.target) && !toggle.contains(e.target)) closeFormats(false);
  });
  toggle.onmousedown = (e) => e.preventDefault();
  toggle.onclick = (event) => {
    if (closeFormats()) return;
    visual.syncSelection();
    help.textContent = '';
    shelf.hidden = false;
    // Stay near Insert, moving only far enough to clear a highlighted line.
    shelf.style.removeProperty('top');
    const selection = window.getSelection();
    if (visual.active() && selection.rangeCount && el('visual-editor').contains(selection.anchorNode)) {
      const selected = selection.getRangeAt(0).getBoundingClientRect();
      const menu = shelf.getBoundingClientRect();
      const panel = el('write-panel').getBoundingClientRect();
      const overlaps =
        selected.left < menu.right &&
        selected.right > menu.left &&
        selected.bottom > menu.top &&
        selected.top < menu.bottom;
      if (overlaps && selected.bottom + 8 + menu.height <= panel.bottom)
        shelf.style.top = selected.bottom - panel.top + 8 + 'px';
    }
    toggle.setAttribute('aria-expanded', 'true');
    if (!event.detail) shelf.querySelector('button').focus();
  };
  for (const [kind, name] of labels) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.insert = kind;
    button.textContent = name;
    button.onmousedown = (e) => e.preventDefault();
    button.onclick = () => {
      if (editor.disabled || editor.readOnly) return;
      try {
        const { selectionStart: start, selectionEnd: end, value } = editor;
        const plan = planFormat(value, start, end, kind);
        replace(plan, (start === end || kind === 'page' ? '已插入' : '已应用') + name);
      } catch (error) {
        help.textContent = error.message;
      }
    };
    el('format-options').append(button);
  }
  return {
    replace,
    closeFormats,
    reset() {
      closeFormats(false);
      clearUndo();
    },
  };
};

// Format whole lines so a partial selection never splits a sentence or a link.
function planFormat(source, start, end, kind) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > source.length)
    throw new Error('正文已更新，请重新选择文字。');
  const selected = start !== end;
  const left = source.slice(0, start).lastIndexOf('\n') + 1;
  const next = source.indexOf('\n', selected ? end - 1 : end);
  const right = next === -1 ? source.length : next;
  if (selected) {
    start = left;
    end = kind === 'page' ? left : right;
  } else if (start !== left) {
    start = end = right;
  }
  const before = source.slice(0, start);
  const value = source.slice(start, end);
  const after = source.slice(end);
  let fence = '',
    block = '';
  for (const line of before.split('\n')) {
    const marker = /^\s*(```|~~~)/.exec(line)?.[1];
    if (marker && (!fence || marker === fence)) fence = fence ? '' : marker;
    if (fence) continue;
    if (/^:::[ \t]*$/.test(line)) block = '';
    else if (/^::: (center|left|right|keep|row)\b/.test(line)) block = line.split(' ')[1];
  }
  if (fence || /^\s*(?:```|~~~|:::)/m.test(value)) throw new Error('请选择普通文字，避开代码和排版指令。');
  // Inserting a standalone block from a header or table should leave that block intact.
  if (!selected && block && kind !== 'name') {
    const closing = /^:::[ \t]*$/m.exec(after);
    if (closing) {
      const at = start + closing.index + closing[0].length;
      return planFormat(source, at, at, kind);
    }
  }
  if (block === 'row' || (block && ['center', 'columns', 'three', 'page'].includes(kind)))
    throw new Error('这里已有排版块，请把光标移到结束标记 ::: 后再插入。');

  const titles = { name: ['# ', '姓名'], section: ['## ', '工作经历'], entry: ['### ', '公司名称'] };
  let body,
    focus,
    offset = 0;
  if (Object.hasOwn(titles, kind)) {
    if (value.includes('\n')) throw new Error('标题只占一行，请选择单行文字。');
    const [prefix, sample] = titles[kind];
    focus = value.replace(/^#{1,6}[ \t]+/, '') || sample;
    body = prefix + focus;
    offset = prefix.length;
    if (kind === 'entry' && !focus.includes(' | ')) {
      if (value) {
        body += ' | ';
        offset = body.length;
        focus = '时间';
        body += focus;
      } else body += ' | 2024.01 - 至今';
    }
  } else if (kind === 'bullet') {
    const lines = (value || '具体成果').split('\n');
    body = lines
      .map((line) => (!line.trim() || /^\s*(?:[-*+]|\d+[.)])\s/.test(line) ? line : '- ' + line))
      .join('\n');
    focus = value ? body : '具体成果';
    offset = value ? 0 : 2;
  } else if (kind === 'center') {
    focus = value || '居中文字';
    body = '::: center\n' + focus + '\n:::';
    offset = '::: center\n'.length;
  } else if (kind === 'columns' || kind === 'three') {
    const sample =
      kind === 'three' ? ['公司名称', '岗位名称', '2024.01 - 至今'] : ['岗位名称', '2024.01 - 至今'];
    const cells = value ? value.split(/\n| \|\| /) : sample;
    if (cells.length > sample.length || cells.some((cell) => !cell.trim() || cell.includes('||')))
      throw new Error('请每行选一列内容，最多选择' + sample.length + '行，且不要包含空行。');
    const labels = kind === 'three' ? ['公司名称', '岗位名称', '时间'] : ['岗位名称', '时间'];
    focus = cells[0];
    body = '::: row\n' + [...cells, ...labels.slice(cells.length)].join(' || ') + '\n:::';
    offset = '::: row\n'.length;
  } else if (kind === 'page') {
    if (/(^|\n)::: page\s*$/.test(before) || /^\s*::: page[ \t]*(\n|$)/.test(after))
      throw new Error('这里已有分页符。');
    body = '::: page';
    focus = '';
    offset = body.length + 1;
  } else throw new Error('不支持这种格式。');

  if (body === value) throw new Error('选中的内容已使用此格式。');
  const prefix = before && !before.endsWith('\n') ? '\n' : '';
  const suffix = !after.startsWith('\n') && (after || kind === 'page') ? '\n' : '';
  const text = prefix + body + suffix;
  PaperCore.validateMarkdown(before + text + after);
  const selectStart = start + prefix.length + offset;
  return { start, end, text, selectStart, selectEnd: selectStart + focus.length };
}
