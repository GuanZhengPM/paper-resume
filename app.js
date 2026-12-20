'use strict';
const $ = (id) => document.getElementById(id);
const editor = $('editor');
const paper = $('resume');
const renderer = PaperRenderer.create(marked, { readLineStyle, lineStyleAttributes });
const renderMode = new URLSearchParams(location.search).get('view') === 'render';
if (renderMode) document.body.classList.add('render-mode');
let current = PaperCore.document({ markdown: '' }),
  activeId = null,
  activeName = '',
  sync = null,
  baseline = null,
  saveTimer,
  previewTimer,
  busy = false,
  previewRunning = false,
  pendingPreview = false,
  previewGeneration = 0;
let pdfjsPromise;
let candidate = null;
let renderedPreviewKey = '';
let failedPreviewKey = '';
const visual = createVisualEditor(editor, formatState, notify);
const writing = PaperWriting(editor, visual);
let starter = null;
let opening = false;
let renameTask = null;
const pendingKey = 'paper-resume-pending:';
const workspace = PaperWorkspace({
  writing,
  newResume,
  cancelTemplate,
  request,
  notify,
  openDocument,
  home,
  readFile,
  refreshLibrary: listResumes,
  onResize: schedulePreview,
});

const imageDrag = PaperImageDrag.create({
  panel: $('pdf-pages'),
  reset: $('image-reset-position'),
  onBegin: (revision) => {
    if (busy || !sync?.isConnected() || revision !== sync.getRevision()) return false;
    setBusy(true);
    sync.pause();
    return true;
  },
  onEnd: () => {
    sync?.resume();
    setBusy(false);
    schedulePreview();
  },
  onError: (message) => {
    notify(message);
    renderedPreviewKey = '';
  },
  onMove: async (imageId, position, revision) => {
    const id = activeId;
    await sync.flush();
    if (id !== activeId || !sync.isConnected() || revision !== sync.getRevision())
      throw new Error('正文已更新，请在新预览中重新移动图片。');
    const result = await request(api('/api/image-position'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRevision: revision, imageId, position }),
    });
    sync.adopt(result.document);
    imageDrag.setRevision(result.document.revision);
  },
});
function api(path, id = activeId, from = starter) {
  if (!id) return path;
  const params = new URLSearchParams({ id });
  if (from) params.set('from', from);
  return path + '?' + params;
}
async function request(url, options) {
  const response = await fetch(url, { cache: 'no-store', ...options });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || '操作失败');
  return result;
}
function notify(message) {
  const dialog = document.querySelector('dialog[open]');
  if (dialog && message) {
    let note = dialog.querySelector('.dialog-notice');
    if (!note) {
      note = document.createElement('p');
      note.className = 'dialog-notice';
      note.setAttribute('role', 'alert');
      dialog.querySelector('form').append(note);
    }
    note.textContent = message;
    return;
  }
  $('notice').textContent = message;
  $('notice').hidden = !message;
}
$('notice').addEventListener('click', () => notify(''));
function storageKey() {
  return 'paper-resume-v4:' + activeId;
}
function persist() {
  if (renderMode || !activeId) return;
  try {
    // An untouched sample has no browser draft, no library entry and no last-edited marker.
    const key = pendingKey + activeId;
    if (starter) {
      if (!baseline || JSON.stringify(current) === JSON.stringify(baseline)) {
        localStorage.removeItem(key);
        if (location.search === '?draft=' + activeId) history.replaceState(null, '', '?view=home');
        return;
      }
      localStorage.setItem(
        key,
        JSON.stringify({
          document: current,
          baseline,
          from: starter,
          updatedAt: new Date().toISOString(),
        })
      );
      if (location.search !== '?draft=' + activeId) history.replaceState(null, '', '?draft=' + activeId);
      return;
    }
    localStorage.setItem(storageKey(), JSON.stringify({ document: current, baseline }));
    localStorage.removeItem(key);
  } catch {
    notify('浏览器无法保留草稿，请检查本机存储空间。');
  }
}
function render() {
  const s = current.settings;
  paper.innerHTML = renderer.parse(current.markdown);
  $('photo-options').hidden = !paper.querySelector('.resume-photo');
  paper.dataset.photoHeight = s.photoHeight || '';
  paper._imagePositions = s.imagePositions || {};
  paper.dataset.theme = s.theme;
  paper.dataset.template = s.templateId || '';
  $('template-select').value = s.templateId || '';
  paper.dataset.font = PaperCore.settingSchema.fontFamily.enum.includes(s.fontFamily)
    ? s.fontFamily
    : 'custom';
  paper.style.setProperty('--local-font', JSON.stringify(s.fontFamily));
  $('custom-font-field').hidden = paper.dataset.font !== 'custom';
  if (document.activeElement !== $('custom-font-name'))
    $('custom-font-name').value = paper.dataset.font === 'custom' ? s.fontFamily : '';
  paper.dataset.density = s.density;
  for (const [name, key, unit] of [
    ['resume-font', 'fontSize', 'pt'],
    ['margin-vertical', 'marginVertical', 'mm'],
    ['margin-horizontal', 'marginHorizontal', 'mm'],
    ['experience-gap', 'experienceGap', 'mm'],
    ['experience-inner', 'experienceInner', 'mm'],
    ['role-gap', 'roleGap', 'mm'],
  ])
    paper.style.setProperty('--' + name, (s[key] ?? (key === 'roleGap' ? 1 : '')) + unit);
  paper.style.setProperty('--page-spacing', (s.pageSpacing || 0) + 'mm');
  paper.style.setProperty('--margin-top', (s.marginTop || s.marginVertical) + 'mm');
  paper.style.setProperty('--margin-bottom', (s.marginBottom || s.marginVertical) + 'mm');
  if (s.lineHeight) paper.style.setProperty('--custom-leading', s.lineHeight);
  else paper.style.removeProperty('--custom-leading');
  renderer.decorate(paper);
  document.fonts.ready.then(() => renderer.decorate(paper));
  $('print-settings').textContent =
    `@page{size:A4;margin:${s.marginTop || s.marginVertical}mm ${s.marginHorizontal}mm ${s.marginBottom || s.marginVertical}mm}`;
  document.querySelectorAll('[data-setting]').forEach((control) => {
    if (control === document.activeElement) return;
    const k = control.dataset.setting;
    if (k === 'photoHeight') {
      const manual = Object.entries(s.imagePositions || {}).find(([id]) => id.startsWith('照片:'))?.[1];
      control.value = manual ? String(Math.round(manual.height * 100) / 100) : s.photoHeight || '';
      return;
    }
    if (k === 'fontFamily') {
      control.value = paper.dataset.font;
      return;
    }
    const defaults = { roleGap: 1, lineHeight: s.density === 'compact' ? 1.28 : 1.38 };
    control.value = s[k] || defaults[k] || s.marginVertical;
  });
}
function accept(doc) {
  current = PaperCore.document(doc);
  if (editor.value !== current.markdown) {
    writing.reset();
    editor.value = current.markdown;
    visual.refresh();
  }
  render();
  persist();
  formatState();
}
function download(value, name, type) {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function changed() {
  sync?.markDirty();
  render();
  persist();
  if (sync?.isConnected()) {
    $('save-status').classList.add('saving');
    $('save-status').textContent = '保存中';
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => sync?.flush(), 400);
}
function formatState() {
  document
    .querySelectorAll('[data-format]')
    .forEach((b) => (b.disabled = busy || editor.selectionStart === editor.selectionEnd));
}
editor.addEventListener('input', () => {
  current = PaperCore.document({ ...current, markdown: editor.value });
  changed();
  formatState();
});
['select', 'keyup', 'click'].forEach((type) => editor.addEventListener(type, formatState));
function selectSource(start, end) {
  if (busy || editor.disabled) return;
  writing.closeFormats(false);
  workspace.pane('write');
  visual.jump(start, end);
}
async function newResume(template, button) {
  if (busy || activeId || opening) return;
  const id = crypto.randomUUID();
  button.disabled = true;
  try {
    const sample = await request(api('/api/document', id, template));
    if (activeId || opening || $('home-view').hidden || document.querySelector('dialog[open]')) return;
    await openDocument(id, sample.fileName, template, sample);
  } catch (error) {
    notify(error.message);
  } finally {
    button.disabled = false;
  }
}

function localDrafts(documents) {
  // The first write can fail, for instance while a Markdown block is still open.
  // Such a draft is recoverable from the same list as other documents.
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(pendingKey)) continue;
      const id = key.slice(pendingKey.length);
      if (documents.some((item) => item.id === id)) continue;
      const { document, from, updatedAt } = JSON.parse(localStorage.getItem(key));
      const name = PaperCore.inspect(document.markdown).headings[0]?.title || '新简历';
      documents.push({ id, name, from, updatedAt });
    }
  } catch {}
  return documents;
}

async function listResumes() {
  const { documents } = await request('/api/documents');
  workspace.renderLibrary(localDrafts(documents), activeId);
  return documents;
}

function rememberDocument() {
  if (renderMode || starter || !activeId) return;
  history.replaceState(null, '', '?resume=' + encodeURIComponent(activeId));
  try {
    localStorage.setItem('paper-resume-last-edited', activeId);
  } catch {}
}

async function leaveDocument() {
  clearTimeout(saveTimer);
  if (sync) {
    await renameTask;
    await sync.flush();
    sync.stop();
    sync = null;
  }
  clearTimeout(previewTimer);
  previewGeneration++;
  starter = null;
  activeId = null;
}

async function openDocument(id, name, from = null, sample = null) {
  if (busy || opening) return;
  opening = true;
  try {
    await leaveDocument();
    starter = from;
    activeId = id;
    await loadDocument(id, name, sample);
  } finally {
    opening = false;
  }
  return current;
}
async function loadDocument(id, name, sample) {
  updateBrand();
  activeName = name || '';
  baseline = null;
  let initialDraft = false;
  current = PaperCore.document({ markdown: '' });
  if (sample) current = PaperCore.document(sample);
  else if (!renderMode)
    try {
      const saved = JSON.parse(
        localStorage.getItem(pendingKey + id) || localStorage.getItem(storageKey()) || 'null'
      );
      if (saved?.document) {
        current = PaperCore.document(saved.document);
        baseline = saved.baseline;
        initialDraft = true;
      } else if (id === 'primary') {
        const old = JSON.parse(localStorage.getItem('paper-resume-working-v3') || 'null');
        if (old?.document) {
          current = PaperCore.document(old.document);
          baseline = old.baseline;
          initialDraft = true;
        } else {
          const legacy = JSON.parse(localStorage.getItem('paper-resume-zhao-v2') || 'null');
          if (legacy?.markdown) {
            const settings = Object.fromEntries(
              Object.keys(PaperCore.defaults)
                .filter((k) => legacy[k] !== undefined)
                .map((k) => [k, legacy[k]])
            );
            current = PaperCore.document({ markdown: legacy.markdown, settings });
            baseline = JSON.parse(localStorage.getItem('paper-resume-zhao-v2-synced') || 'null');
            initialDraft = true;
          }
        }
      }
    } catch {}
  if (!activeName) activeName = PaperCore.inspect(current.markdown).headings[0]?.title || '';
  editor.value = current.markdown;
  render();
  workspace.setView(true, id);
  if (!renderMode) visual.open();
  imageDrag.install([], null);
  failedPreviewKey = '';
  $('preview-retry').hidden = true;
  $('pdf-pages').scrollTop = 0;
  editor.scrollTop = 0;
  notify('');
  $('document-name').textContent = activeName;
  $('pdf-pages').replaceChildren();
  $('preview-status').textContent = '';
  $('save-status').classList.remove('saving');
  $('save-status').textContent = '载入中';

  sync = createDocumentSync({
    url: () => api('/api/document', id),
    getState: () => current,
    isComposing: () => visual.isComposing(),
    applyState: (doc) => {
      if (doc.fileName) {
        activeName = doc.fileName;
        $('document-name').textContent = activeName;
      }
      accept(doc);
    },
    initialDraft,
    baseline,
    readOnly: renderMode,
    onError: (error) => notify('同步失败：' + error.message),
    onSynced: (doc) => {
      baseline = PaperCore.document(doc);
      if (starter && !doc.unsaved) {
        starter = null;
        rememberDocument();
        listResumes().catch((error) => notify(error.message));
      }
      if (!doc.unsaved) persist();
    },
    onConflict: (show) => ($('sync-conflict').hidden = !show),
    onStatus: (mode, name) => {
      if (name) {
        activeName = name;
        $('document-name').textContent = name;
      }
      $('save-status').classList.remove('saving');
      $('save-status').textContent =
        mode === 'connected' ? '' : mode === 'conflict' ? '版本冲突' : '本机草稿';
      if (mode === 'connected') {
        if ($('notice').textContent.startsWith('同步失败：')) notify('');
        if (!renderMode) schedulePreview();
      }
    },
  });
  await sync.start(sample);
  if (id !== activeId || renderMode) return;
  if (sample) {
    const heading = /^# +(.+)$/m.exec(current.markdown);
    if (heading) {
      const end = heading.index + heading[0].length;
      const start = end - heading[1].length;
      editor.setSelectionRange(start, end);
      if (!matchMedia('(pointer: coarse)').matches) visual.focusAt(start, end);
    }
    formatState();
  } else if (sync.getRevision()) {
    rememberDocument();
  }
}
function schedulePreview() {
  if (renderMode || imageDrag.isDragging() || !sync?.isConnected()) return;
  clearTimeout(previewTimer);
  // Only debounce resizing. An edit has already waited for autosave.
  const rendered = $('pdf-pages').querySelector('canvas')?.dataset.revision;
  previewTimer = setTimeout(drawPdf, rendered === sync.getRevision() ? 300 : 0);
}
function previewSize() {
  const panel = $('pdf-pages'),
    css = getComputedStyle(panel);
  const available = panel.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
  const height = panel.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) - 28;
  const natural = 794; // A4 at 96 CSS pixels per inch.
  const standard = Math.min(natural, available);
  const fullPage = Math.floor((height * 210) / 297);
  const button = $('page-fit');
  const alternate = button.getAttribute('aria-pressed') === 'true';
  // If the whole page already fits, offer a readable 1:1 view instead.
  const enlarge = fullPage >= standard;
  const width = Math.max(1, alternate ? (enlarge ? natural : fullPage) : standard);
  button.hidden = enlarge && standard === natural;
  button.title = alternate ? '适应宽度' : enlarge ? '实际大小' : '整页查看';
  button.setAttribute('aria-label', button.title);
  button.querySelector('use').setAttribute('href', alternate ? '#fit-width' : '#expand');
  panel.classList.toggle('actual-size', alternate && enlarge);
  panel.style.setProperty('--page-width', (alternate ? width : natural) + 'px');
  return { width, ratio: Math.min(4, Math.max(1, window.devicePixelRatio || 1)) };
}
$('preview-retry').addEventListener('click', () => {
  failedPreviewKey = '';
  schedulePreview();
});
function previewKey(id, rev, size) {
  return [id, rev, size.width, size.ratio].join(':');
}
if (!renderMode) {
  new ResizeObserver(() => schedulePreview()).observe($('pdf-pages'));
  const watchDensity = () => {
    const query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener(
      'change',
      () => {
        watchDensity();
        schedulePreview();
      },
      { once: true }
    );
  };
  watchDensity();
}
function loadPdfLibrary() {
  if (!pdfjsPromise)
    pdfjsPromise = import('./vendor/pdf.mjs?v=6.4.299').then((module) => {
      module.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.mjs?v=6.4.299';
      return module;
    });
  return pdfjsPromise;
}
async function drawPdf() {
  if (previewRunning) {
    pendingPreview = true;
    return;
  }
  if (!activeId || !sync?.getRevision() || !$('pdf-pages').clientWidth) return;
  previewRunning = true;
  pendingPreview = false;
  const id = activeId,
    rev = sync.getRevision(),
    generation = previewGeneration,
    size = previewSize(),
    key = previewKey(id, rev, size);
  // A queued resize or sync poll must not dismiss a retry the user is about to click.
  if (failedPreviewKey === key) {
    previewRunning = false;
    return;
  }
  failedPreviewKey = '';
  if (renderedPreviewKey === key && $('pdf-pages').querySelector('canvas')) {
    $('preview-status').textContent = '';
    $('preview-retry').hidden = true;
    previewRunning = false;
    return;
  }
  $('preview-retry').hidden = true;
  $('preview-status').textContent = '';
  $('pdf-pages').setAttribute('aria-busy', 'true');
  if (!$('pdf-pages').children.length || $('pdf-pages').querySelector('.preview-loading')) {
    $('pdf-pages').replaceChildren();
    const loading = document.createElement('p');
    loading.className = 'preview-loading';
    loading.textContent = '正在生成 PDF 预览…';
    $('pdf-pages').append(loading);
  }
  try {
    const previewMarkdown = baseline?.markdown ?? current.markdown;
    const result = await request(api('/api/preview', id) + '&revision=' + rev);
    if (id !== activeId || generation !== previewGeneration || rev !== sync.getRevision()) return;
    const pdfjs = await loadPdfLibrary();
    const task = pdfjs.getDocument({ url: result.basePdfUrl || result.pdfUrl });
    const pdf = await task.promise;

    const locator = PaperLocate.create(previewMarkdown);
    const fragment = document.createDocumentFragment();
    try {
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (size.width / base.width) * size.ratio });
        const canvas = document.createElement('canvas');
        canvas.dataset.revision = rev;
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const [, annotations, layer] = await Promise.all([
          page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise,
          page.getAnnotations(),
          page.getTextContent().catch(() => null),
        ]);
        const block = document.createElement('div');
        block.className = 'pdf-page';
        const surface = document.createElement('div');
        surface.className = 'pdf-page-surface';
        surface.dataset.page = number;
        surface.dataset.width = (base.width * 25.4) / 72;
        surface.dataset.height = (base.height * 25.4) / 72;
        surface.append(canvas);
        if (layer)
          locator.install(surface, layer.items, base, (start, end) => {
            if (
              id === activeId &&
              generation === previewGeneration &&
              rev === sync?.getRevision() &&
              editor.value === previewMarkdown &&
              !imageDrag.isDragging()
            )
              selectSource(start, end);
          });
        for (const ann of annotations) {
          if (ann.subtype !== 'Link' || !ann.url || !Array.isArray(ann.rect)) continue;
          const [x1, y1, x2, y2] = ann.rect;
          const link = document.createElement('a');
          link.className = 'pdf-link';
          link.href = ann.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.title = ann.url;
          link.style.left = (Math.min(x1, x2) / base.width) * 100 + '%';
          link.style.top = ((base.height - Math.max(y1, y2)) / base.height) * 100 + '%';
          link.style.width = (Math.abs(x2 - x1) / base.width) * 100 + '%';
          link.style.height = (Math.abs(y2 - y1) / base.height) * 100 + '%';
          surface.append(link);
        }
        block.append(surface);
        const label = document.createElement('div');
        label.className = 'pdf-page-label';
        label.textContent = number + ' / ' + pdf.numPages;
        block.append(label);
        fragment.append(block);
      }
    } finally {
      await pdf.loadingTask.destroy();
    }
    if (id !== activeId || generation !== previewGeneration || rev !== sync.getRevision()) return;
    if (imageDrag.isDragging()) {
      pendingPreview = true;
      return;
    }
    $('pdf-pages').replaceChildren(fragment);
    imageDrag.install(result.images || [], rev);
    renderedPreviewKey = key;
    if (key !== previewKey(id, rev, previewSize())) pendingPreview = true;
    $('preview-status').textContent = '';
  } catch (error) {
    const stale =
      id !== activeId ||
      generation !== previewGeneration ||
      rev !== sync?.getRevision() ||
      error?.message?.includes('预览版本已更新');
    if (stale) {
      if (id === activeId && rev !== sync?.getRevision()) pendingPreview = true;
      return;
    }
    console.error('PDF preview failed:', error);
    failedPreviewKey = key;
    $('preview-status').textContent = '预览暂不可用';
    const loading = $('pdf-pages').querySelector('.preview-loading');
    $('preview-retry').hidden = false;
    loading?.remove();
  } finally {
    $('pdf-pages').setAttribute('aria-busy', 'false');
    previewRunning = false;
    if (pendingPreview) {
      pendingPreview = false;
      schedulePreview();
    }
  }
}
function inspectLayout() {
  const box = paper.getBoundingClientRect();
  const css = getComputedStyle(paper);
  const blocks = [...paper.querySelectorAll('h1,h2,h3,h4,p,li,.layout-row>div,img')].map((el) => {
    const b = el.getBoundingClientRect();
    return {
      kind: el.tagName.toLowerCase(),
      text: el.textContent.slice(0, 60),
      fontSizePt: Math.round(parseFloat(getComputedStyle(el).fontSize) * 0.75 * 100) / 100,
      topMm: (b.top - box.top) / (96 / 25.4),
      heightMm: b.height / (96 / 25.4),
      overflow: b.right > box.right + 1 || b.left < box.left - 1 || el.scrollWidth > el.clientWidth + 2,
    };
  });
  const last = Math.max(0, ...blocks.map((b) => b.topMm + b.heightMm));
  return {
    estimatedPages: Math.max(1, Math.ceil((last + parseFloat(css.paddingBottom) / (96 / 25.4)) / 297)),
    remainingMmEstimated: Math.max(0, 297 - last - parseFloat(css.paddingBottom) / (96 / 25.4)),
    overflow: blocks.filter((b) => b.overflow),
    blocks,
  };
}
window.PaperApp = {
  getState: () => current,
  getRevision: () => sync?.getRevision(),
  inspectLayout,
  renderSnapshot: (doc) => {
    if (!renderMode) throw new Error('仅渲染快照可用');
    accept(doc);
  },
};
async function home() {
  if (busy || opening) return;
  opening = true;
  const origin = starter;
  try {
    await leaveDocument();
    updateBrand();
    workspace.setView(false);
    $('document-name').textContent = '';
    notify('');
    history.replaceState(null, '', location.pathname + '?view=home');
    const entry =
      origin === 'blank'
        ? $('tour-open')
        : document.querySelector('.template-card[data-template="' + origin + '"]');
    entry?.focus({ preventScroll: true });
  } finally {
    opening = false;
  }
  await listResumes();
}
function formatShortcut(event) {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing) return;
  const key = event.key.toLowerCase();
  const format = { b: 'bold', i: 'italic', u: 'underline' }[key];
  if (!format && key !== 'k') return;
  event.preventDefault();
  // The selection event may still be queued when a shortcut follows selection.
  formatState();
  if (format) document.querySelector('[data-format="' + format + '"]').click();
  else $('link-open').click();
}
editor.addEventListener('keydown', formatShortcut);
visual.shortcut(formatShortcut);
document.querySelectorAll('[data-setting]').forEach((control) =>
  control.addEventListener('change', () => {
    if (!control.reportValidity()) return;
    if (control.dataset.setting === 'fontFamily' && control.value === 'custom') {
      $('custom-font-field').hidden = false;
      $('custom-font-name').focus();
      return;
    }
    try {
      current = PaperCore.document({
        ...current,
        settings: PaperCore.normalizeSettings({ [control.dataset.setting]: control.value }, current.settings),
      });
      changed();
    } catch (error) {
      notify(error.message);
      render();
    }
  })
);
document.querySelectorAll('[data-format]').forEach((button) => {
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => {
    const start = editor.selectionStart,
      end = editor.selectionEnd;
    if (start === end) return;
    const delimiter = { bold: '**', italic: '*', underline: '++' }[button.dataset.format];
    const selected = editor.value.slice(start, end);
    const surrounded =
      editor.value.slice(start - delimiter.length, start) === delimiter &&
      editor.value.slice(end, end + delimiter.length) === delimiter;
    const wrapped =
      selected.length >= delimiter.length * 2 &&
      selected.startsWith(delimiter) &&
      selected.endsWith(delimiter);
    const remove = surrounded || wrapped;
    const padding = surrounded ? delimiter.length : 0;
    const from = start - padding;
    const text = surrounded
      ? selected
      : wrapped
        ? selected.slice(delimiter.length, -delimiter.length)
        : delimiter + selected + delimiter;
    const inside = remove ? 0 : delimiter.length;
    writing.replace(
      {
        start: from,
        end: end + padding,
        text,
        selectStart: from + inside,
        selectEnd: from + text.length - inside,
      },
      (remove ? '已取消' : '已应用') + button.getAttribute('aria-label')
    );
  });
});
function setBusy(value, layout = false) {
  busy = value;
  $('smart-layout').querySelector('span').textContent = value && layout ? '排版中…' : '一键排版';
  editor.disabled = value;
  visual.setBusy(value);
  document
    .querySelectorAll(
      '[data-setting],#template-select,#custom-font-name,#smart-layout,#pdf-download,#image-open,#new-resume,#syntax-open,#undo-format'
    )
    .forEach((c) => (c.disabled = value));
  $('link-open').disabled = value;
  formatState();
}
async function autoLayout() {
  if (busy) return;
  setBusy(true, true);
  const connection = sync;
  try {
    await renameTask;
    await connection?.flush();
    if (!connection?.isConnected()) {
      notify('请先连接服务或处理版本冲突。');
      return;
    }
    connection.pause();
    const result = await request(api('/api/layout'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRevision: connection.getRevision(), mode: 'editor' }),
    });
    if (result.fits) connection.adopt(result.document);
    else notify(result.message);
  } catch (error) {
    notify(error.message);
  } finally {
    connection?.resume();
    setBusy(false);
  }
}
$('smart-layout').addEventListener('click', autoLayout);
$('pdf-download').addEventListener('click', async () => {
  const connection = sync;
  await renameTask;
  await connection?.flush();
  if (connection !== sync) return;
  if (!connection?.isConnected()) {
    notify('同步完成后才能导出。');
    return;
  }
  const button = $('pdf-download');
  if (button.disabled) return;
  const filename = activeName + '.pdf';
  button.disabled = true;
  button.querySelector('span').textContent = '导出中…';
  try {
    const response = await fetch(api('/api/pdf') + '&revision=' + connection.getRevision() + '&download=1');
    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error?.message || '导出失败');
    }
    download(await response.blob(), filename, 'application/pdf');
  } catch (error) {
    notify(error.message);
  } finally {
    button.disabled = busy;
    button.querySelector('span').textContent = '导出 PDF';
  }
});
async function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(file);
  });
}

function imagePositions() {
  const select = $('image-position');
  if ($('image-kind').value === 'qr') {
    select.replaceChildren(new Option('右上角', 'right'), new Option('左上角', 'left'));
    select.hidden = false;
    return;
  }
  select.replaceChildren(new Option('左上角', ''));
  const headings = PaperCore.inspect(editor.value).headings;
  for (const heading of headings) {
    if (headings.filter((h) => h.title === heading.title).length === 1)
      select.add(new Option('行内：' + heading.title, heading.title));
  }
  select.hidden = $('image-kind').value !== 'logo';
}
$('image-open').addEventListener('click', () => {
  $('image-form').reset();
  imagePositions();
  $('image-dialog').showModal();
});
$('image-kind').addEventListener('change', imagePositions);
$('image-close').addEventListener('click', () => $('image-dialog').close());
$('image-dialog').addEventListener('cancel', (event) => {
  if ($('image-close').disabled) event.preventDefault();
});
$('image-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const connection = sync;
  const form = event.currentTarget;
  const button = form.querySelector('[type=submit]');
  if (!connection || button.disabled) return;
  for (const control of form.elements) control.disabled = true;
  button.textContent = '插入中…';
  try {
    await connection.flush();
    if (connection !== sync) return;
    if (!connection.isConnected()) return notify('同步完成后才能插入图片。');
    const file = $('image-file').files[0];
    if (!file || file.size > 2 * 1024 * 1024) throw new Error('图片不能超过 2MB。');
    const kind = $('image-kind').value;
    const result = await request(api('/api/image'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedRevision: connection.getRevision(),
        data: await readFile(file),
        kind,
        position: kind === 'qr' ? $('image-position').value : kind === 'photo' ? 'right' : 'left',
        ...(kind === 'logo' && $('image-position').value ? { heading: $('image-position').value } : {}),
      }),
    });
    if (connection !== sync) return;
    connection.adopt(result.document);
    $('image-dialog').close();
  } catch (error) {
    notify(error.message);
  } finally {
    for (const control of form.elements) control.disabled = false;
    button.textContent = '插入图片';
  }
});
$('draft-download').addEventListener('click', () =>
  download(current.markdown, '未同步草稿.md', 'text/markdown')
);
$('sync-load').addEventListener('click', () => sync.loadLatest());
window.paperReady = (async () => {
  if (renderMode) {
    await openDocument('primary');
    return current;
  }
  const [, documents] = await Promise.all([workspace.gallery(), listResumes()]);
  const query = new URLSearchParams(location.search);
  if (query.get('view') === 'try') {
    await newResume('projects', document.querySelector('.template-card[data-template=projects]'));
    return current;
  }
  if (query.get('view') === 'home') return current;
  let remembered;
  try {
    remembered = localStorage.getItem('paper-resume-last-edited');
  } catch {}
  const selected =
    documents.find((d) => d.id === (query.get('resume') || query.get('draft'))) ||
    documents.find((d) => d.id === remembered) ||
    [...documents].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
  if (selected) await openDocument(selected.id, selected.name, selected.from);
  else history.replaceState(null, '', location.pathname);
  return current;
})().catch((error) => {
  notify(error.message);
  throw error;
});

const renameField = $('rename-name');
$('document-name').addEventListener('click', () => {
  if (busy || opening || renameTask) return;
  renameField.value = activeName;
  renameField.hidden = false;
  $('document-name').hidden = true;
  renameField.focus();
  renameField.select();
});
renameField.addEventListener('keydown', (event) => {
  if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
  event.preventDefault();
  if (event.key === 'Escape') renameField.value = '';
  renameField.blur();
  $('document-name').focus();
});
renameField.addEventListener('blur', () => {
  const name = renameField.value.trim();
  renameField.hidden = true;
  $('document-name').hidden = false;
  if (!name || name === activeName) return;
  renameTask = renameDocument(name).finally(() => {
    renameTask = null;
  });
});

async function renameDocument(name) {
  const connection = sync;
  try {
    await connection.flush();
    if (connection !== sync || !connection.isConnected()) return notify('请先处理同步问题。');
    const result = await request(api('/api/rename'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, expectedRevision: connection.getRevision() }),
    });
    if (connection !== sync) return;
    connection.renamed(result.document);
    activeName = result.name;
    $('document-name').textContent = activeName;
    if (!$('sidebar').hidden) await listResumes();
  } catch (error) {
    notify(error.message);
  }
}

let linkSelection;
$('link-open').addEventListener('mousedown', (event) => event.preventDefault());
$('link-open').addEventListener('click', () => {
  linkSelection = {
    start: editor.selectionStart,
    end: editor.selectionEnd,
    source: editor.value,
    id: activeId,
  };
  $('link-text').value = editor.value.slice(linkSelection.start, linkSelection.end);
  $('link-url').value = '';
  $('link-dialog').showModal();
  ($('link-text').value ? $('link-url') : $('link-text')).focus();
});
$('link-close').addEventListener('click', () => $('link-dialog').close());
$('link-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!linkSelection || linkSelection.id !== activeId || linkSelection.source !== editor.value) {
    $('link-dialog').close();
    notify('正文已更新，请重新选中文字插入链接。');
    return;
  }
  let address = $('link-url').value.trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(address)) address = 'https://' + address;
  try {
    const url = new URL(address);
    if (!['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)) throw new Error();
  } catch {
    notify('请填写有效的网站、邮箱或电话链接。');
    return;
  }
  const text = $('link-text')
    .value.replace(/[\\[\]]/g, '\\$&')
    .replace(/\r?\n/g, ' ');
  address = address
    .replace(/\s/g, (c) => encodeURIComponent(c))
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29');
  const { start, end } = linkSelection;
  const markdown = '[' + text + '](' + address + ')';
  $('link-dialog').close();
  writing.replace(
    { start, end, text: markdown, selectStart: start, selectEnd: start + markdown.length },
    '已插入链接'
  );
});

function updateBrand() {
  const clickable = Boolean(activeId) && !renderMode;
  const brand = $('home-button');
  brand.dataset.clickable = String(clickable);
  brand.tabIndex = clickable ? 0 : -1;
  if (clickable) {
    brand.setAttribute('role', 'button');
    brand.setAttribute('aria-label', '返回首页');
  } else {
    brand.removeAttribute('role');
    brand.removeAttribute('aria-label');
  }
}
$('home-button').addEventListener('click', () => {
  if (activeId && !renderMode) home().catch((e) => notify(e.message));
});
$('home-button').addEventListener('keydown', (event) => {
  if (activeId && !renderMode && ['Enter', ' '].includes(event.key)) {
    event.preventDefault();
    home().catch((e) => notify(e.message));
  }
});
updateBrand();

$('custom-font-name').addEventListener('change', () => {
  try {
    current = PaperCore.document({
      ...current,
      settings: { ...current.settings, fontFamily: $('custom-font-name').value },
    });
    changed();
  } catch (error) {
    notify(error.message);
    render();
  }
});

// A template is a proposal until the user applies it. Keep the original PDF
// mounted so Cancel is immediate and restores its page and scroll position.
function cancelTemplate() {
  if (!candidate || candidate.saving) return false;
  const previous = candidate;
  candidate = null;
  previous.connection.resume();
  document.body.classList.remove('comparing');
  $('template-pages').hidden = $('template-review').hidden = true;
  $('template-pages').replaceChildren();
  $('pdf-pages').hidden = false;
  $('template-select').value = current.settings.templateId || '';
  setBusy(false);
  workspace.pane(previous.pane);
  return true;
}

async function previewTemplate(template) {
  if (!sync || busy) return;
  if (template === (current.settings.templateId || '')) return;
  if (!template) {
    current = PaperCore.document({ ...current, settings: { ...current.settings, templateId: '' } });
    changed();
    return;
  }
  const session = { connection: sync, pane: $('edit-view').dataset.pane };
  candidate = session;
  setBusy(true);
  $('template-select').value = template;
  $('template-review').hidden = false;
  $('template-status').textContent = '正在生成模板预览…';
  $('template-cancel').disabled = false;
  $('template-apply').disabled = true;
  $('template-apply').textContent = '应用模板';
  $('layout-panel').scrollTop = 0;
  document.body.classList.add('comparing');
  workspace.pane('preview');
  try {
    await renameTask;
    await session.connection.flush();
    if (session !== candidate) return;
    if (!session.connection.isConnected()) throw new Error('请先连接服务或处理版本冲突。');
    session.connection.pause();
    session.revision = session.connection.getRevision();
    const result = await request(api('/api/template'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRevision: session.revision, template, preview: true }),
    });
    if (session !== candidate) return;
    const pdfjs = await loadPdfLibrary();
    const task = pdfjs.getDocument({ data: Uint8Array.from(atob(result.pdf), (c) => c.charCodeAt(0)) });
    const output = document.createDocumentFragment();
    try {
      const pdf = await task.promise;
      for (let n = 1; n <= pdf.numPages; n++) {
        if (session !== candidate) return;
        const page = await pdf.getPage(n);
        const viewport = page.getViewport({ scale: 2 });
        const block = document.createElement('div');
        block.className = 'pdf-page';
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        const label = document.createElement('div');
        label.className = 'pdf-page-label';
        label.textContent = n + ' / ' + pdf.numPages;
        block.append(canvas, label);
        output.append(block);
      }
    } finally {
      await task.destroy();
    }
    if (session !== candidate) return;
    session.doc = result.document;
    $('template-pages').replaceChildren(output);
    $('template-pages').hidden = false;
    $('pdf-pages').hidden = true;
    $('template-status').textContent = '';
    $('template-apply').disabled = false;
    $('template-select').disabled = false;
  } catch (error) {
    if (session === candidate) {
      cancelTemplate();
      notify(error.message);
    }
  }
}

$('template-cancel').onclick = cancelTemplate;
$('template-apply').onclick = async () => {
  const session = candidate;
  if (!session?.doc || session.saving) return;
  session.saving = true;
  $('template-apply').textContent = '应用中…';
  $('template-apply').disabled = $('template-cancel').disabled = $('template-select').disabled = true;
  try {
    if (session.connection !== sync || !sync.isConnected() || sync.getRevision() !== session.revision)
      throw new Error('原文已更新，请重新预览。');
    const result = await request(api('/api/document'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRevision: session.revision, document: session.doc }),
    });
    session.connection.adopt(result);
    $('template-pages').scrollTop = 0;
    $('pdf-pages').scrollTop = 0;
    visual.scroller().scrollTop = 0;
  } catch (error) {
    notify(error.message);
  } finally {
    session.saving = false;
    cancelTemplate();
    schedulePreview();
  }
};

$('template-select').addEventListener('change', () => {
  const template = $('template-select').value;
  if (candidate) cancelTemplate();
  if (busy) return;
  if (template === 'bilingual' && current.settings.templateId !== 'bilingual') {
    $('template-select').value = current.settings.templateId || '';
    $('translation-dialog').showModal();
    return;
  }
  previewTemplate(template);
});
$('translation-dialog').addEventListener('close', (event) => {
  if (event.target.returnValue === 'apply') previewTemplate('bilingual');
  event.target.returnValue = '';
});
