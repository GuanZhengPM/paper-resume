'use strict';

// UI state lives here. Document data, revisions and rendering belong to app.js.
window.PaperWorkspace = function createWorkspace({
  request,
  notify,
  openDocument,
  home,
  readFile,
  refreshLibrary,
  onResize,
  writing,
  newResume,
  cancelTemplate,
}) {
  const el = (id) => document.getElementById(id);
  const view = el('edit-view');
  const sidebar = el('sidebar');
  const layout = el('layout-panel');
  const divider = el('divider');
  const form = el('create-form');
  const dialog = el('create-dialog');
  const fileInput = el('resume-file');
  const template = el('create-template');
  const splitKey = 'paper-resume-editor-width';
  let split = 42;
  let dragging = false;
  let english = false;

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', '#' + name);
    svg.append(use);
    svg.setAttribute('aria-hidden', 'true');
    return svg;
  }
  function text(tag, content) {
    const node = document.createElement(tag);
    node.textContent = content;
    return node;
  }

  function panels(which) {
    if (which !== 'layout') cancelTemplate();
    for (const [name, panel] of [
      ['sidebar', sidebar],
      ['layout', layout],
    ]) {
      const open = name === which;
      panel.hidden = !open;
      document.body.classList.toggle(name + '-open', open);
      el(name + '-toggle').setAttribute('aria-expanded', String(open));
    }
  }

  let libraryIds = [];
  function updateLibraryButton(activeId) {
    const canSwitch = libraryIds.some((id) => id !== activeId);
    el('sidebar-toggle').hidden = !canSwitch;
    if (!canSwitch && !sidebar.hidden) panels(null);
  }
  function setView(editing, activeId) {
    updateLibraryButton(activeId);
    writing.reset();
    panels(null);
    document.body.classList.toggle('editing', editing);
    el('home-view').hidden = editing;
    el('editor-actions').hidden = el('document-title').hidden = view.hidden = !editing;
    el('save-status').textContent = '';
    el('sync-conflict').hidden = true;
    pane('write');
  }

  function renderLibrary(items, activeId) {
    const list = el('resume-list');
    const recent = el('recent-list');
    list.replaceChildren();
    recent.replaceChildren();
    libraryIds = items.map((item) => item.id);
    updateLibraryButton(activeId);
    el('recent').hidden = !items.length;
    el('new-resume').hidden = !activeId;
    const sorted = [...items].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    for (const [index, item] of sorted.entries()) {
      const date = new Date(item.updatedAt);
      const button = document.createElement('button');
      button.className = 'resume-item';
      button.title = item.name;
      button.dataset.id = item.id;
      button.setAttribute('aria-current', String(item.id === activeId));
      button.append(icon('file'), text('span', item.name));
      if (Number.isFinite(date.getTime())) {
        const time = text('time', date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }));
        time.dateTime = date.toISOString();
        time.title = date.toLocaleString('zh-CN');
        button.append(time);
      }
      const open = () => {
        if (activeId && item.id === activeId) return panels(null);
        openDocument(item.id, item.name, item.from).catch((error) => notify(error.message));
      };
      button.onclick = open;
      list.append(button);
      if (index < 3) {
        const entry = button.cloneNode(true);
        entry.className = 'recent-item';
        entry.removeAttribute('aria-current');
        entry.onclick = open;
        recent.append(entry);
      }
    }
  }

  el('sidebar-toggle').onclick = () => {
    const show = sidebar.hidden;
    panels(show ? 'sidebar' : null);
    if (show) refreshLibrary().catch((error) => notify(error.message));
  };
  el('sidebar-close').onclick = () => {
    panels(null);
    el('sidebar-toggle').focus();
  };
  el('layout-toggle').onclick = () => panels(layout.hidden ? 'layout' : null);
  el('layout-close').onclick = () => {
    panels(null);
    el('layout-toggle').focus();
  };
  el('new-resume').onclick = () => home().catch((error) => notify(error.message));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || document.querySelector('dialog[open]') || event.defaultPrevented) return;
    if (writing.closeFormats() || cancelTemplate()) return;
    if (!sidebar.hidden) el('sidebar-close').click();
    else if (!layout.hidden) el('layout-close').click();
    else notify('');
  });
  for (const node of document.querySelectorAll('dialog')) {
    node.addEventListener('close', () => node.querySelector('.dialog-notice')?.remove());
  }
  el('tour-open').onclick = () => newResume('blank', el('tour-open'));
  function updateSample() {
    const bilingual = template.value === 'bilingual';
    const src = 'docs/templates/' + template.value + (bilingual && english ? '-en' : '') + '.png';
    el('sample-image').src = src;
    el('sample-image').alt = template.selectedOptions[0].textContent + '样张';
    el('sample-large').href = src;
    el('sample-switch').hidden = !bilingual;
    el('sample-switch').textContent = english ? '查看中文页' : '查看英文页';
    el('bilingual-hint').hidden = !bilingual;
  }
  function updateFile() {
    const file = fileInput.files[0];
    el('file-caption').textContent = file?.name || '选择文件或拖放至此';
    el('file-field').classList.toggle('has-file', !!file);
    el('clear-file').hidden = !file;
    dialog.querySelector('.dialog-notice')?.remove();
  }
  function showImport(id) {
    form.reset();
    template.value = id;
    english = false;
    updateSample();
    updateFile();
    dialog.showModal();
    fileInput.focus({ preventScroll: true });
  }
  function card(t) {
    const button = document.createElement('button');
    button.className = 'template-card';
    button.dataset.template = t.id;
    const frame = document.createElement('span');
    frame.className = 'template-image';
    for (const id of t.id === 'bilingual' ? [t.id, 'bilingual-en'] : [t.id]) {
      const image = document.createElement('img');
      image.src = 'docs/templates/' + id + '.png';
      image.alt = '';
      image.draggable = false;
      frame.append(image);
    }
    const name = text('strong', t.id === 'academic' ? '科研与论文（英文）' : t.name);
    const mark = document.createElement('img');
    mark.src = 'templates/icon-' + t.id + '.svg';
    mark.alt = '';
    name.prepend(mark);
    button.append(frame, name);
    button.onclick = () => newResume(t.id, button);
    return button;
  }
  async function gallery() {
    const result = await request('/api/templates');
    const templates = result.templates.filter((t) => t.gallery !== false);
    template.replaceChildren(...templates.map((t) => new Option(t.name, t.id)));
    el('template-gallery').replaceChildren(...templates.map(card));
    el('import-open').disabled = !templates.length;
    el('import-open').onclick = () => showImport(templates[0].id);
  }
  template.onchange = () => {
    english = false;
    updateSample();
  };
  el('sample-switch').onclick = () => {
    english = !english;
    updateSample();
  };
  el('create-close').onclick = () => dialog.close();
  el('clear-file').onclick = () => {
    fileInput.value = '';
    updateFile();
    fileInput.focus();
  };
  fileInput.onchange = updateFile;
  fileInput.ondragenter = () => el('file-field').classList.add('drag-over');
  fileInput.ondragleave = fileInput.ondrop = () => el('file-field').classList.remove('drag-over');
  dialog.oncancel = (event) => {
    if (el('create-submit').disabled) event.preventDefault();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const button = el('create-submit');
    if (button.disabled) return;
    const file = fileInput.files[0];
    if (file && !file.size) return notify('文件为空，请选择有内容的简历。');
    if (file && file.size > 25 * 1024 * 1024) return notify('文件不能超过 25 MB，请选择较小的文件。');
    if (file && !/\.(pdf|docx|md|txt|json)$/i.test(file.name))
      return notify('请选择 PDF、DOCX、MD、TXT 或 JSON 文件。');
    const label = button.textContent;
    button.textContent = '正在导入并排版…';
    dialog.querySelector('.dialog-notice')?.remove();
    for (const control of form.elements) control.disabled = true;
    try {
      const body = { name: el('resume-name').value, template: template.value };
      if (file) Object.assign(body, { fileName: file.name, data: await readFile(file) });
      else return;
      const result = await request('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      dialog.close();
      await openDocument(result.id, result.name);
      if (result.warnings.length) notify(result.warnings.join('\n'));
    } catch (error) {
      notify(error.message);
    } finally {
      for (const control of form.elements) control.disabled = false;
      button.textContent = label;
    }
  };

  // Keep the same editor and canvases mounted across mobile view switches.
  function pane(name) {
    view.dataset.pane = name;
    el('show-write').setAttribute('aria-pressed', String(name === 'write'));
    el('show-preview').setAttribute('aria-pressed', String(name === 'preview'));
    if (name === 'preview') {
      writing.closeFormats(false);
      onResize();
    }
  }
  el('show-write').onclick = () => pane('write');
  el('show-preview').onclick = () => pane('preview');
  el('page-fit').onclick = (event) => {
    const button = event.currentTarget;
    const fit = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(fit));
    onResize();
  };

  function resize(percent, save = false) {
    split = Math.round(Math.min(68, Math.max(28, percent)));
    view.style.setProperty('--write-size', split + '%');
    divider.setAttribute('aria-valuenow', String(split));
    if (save)
      try {
        localStorage.setItem(splitKey, String(split));
      } catch {}
  }
  try {
    const saved = Number(localStorage.getItem(splitKey));
    if (Number.isFinite(saved) && saved) resize(saved);
  } catch {}
  divider.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    divider.setPointerCapture(event.pointerId);
    dragging = true;
    view.classList.add('resizing');
  };
  divider.onpointermove = (event) => {
    if (!dragging || !divider.hasPointerCapture(event.pointerId)) return;
    const bounds = view.getBoundingClientRect();
    resize(((event.clientX - bounds.left) / bounds.width) * 100);
  };
  divider.onlostpointercapture = () => {
    dragging = false;
    view.classList.remove('resizing');
    resize(split, true);
  };
  divider.ondblclick = () => resize(42, true);
  divider.onkeydown = (event) => {
    const widths = { ArrowLeft: split - 2, ArrowRight: split + 2, Home: 28, End: 68, Enter: 42 };
    if (!Object.hasOwn(widths, event.key)) return;
    event.preventDefault();
    resize(widths[event.key], true);
  };

  return { gallery, renderLibrary, setView, pane };
};
