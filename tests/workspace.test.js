'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const path = require('node:path');
const { launchBrowser } = require('../lib/render');
const { start } = require('../lib/server');
const library = require('../lib/library');
const store = require('../lib/document-store');

async function latestPreview(page) {
  await page.waitForFunction(() => {
    const canvas = document.querySelector('#pdf-pages canvas');
    return canvas && canvas.dataset.revision === window.PaperApp.getRevision();
  });
}

// Optional visual baselines for the public fixtures only.
async function capture(page, name) {
  if (!process.env.PAPER_TEST_SCREENSHOTS) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter((i) => i.src && i.offsetWidth).map((i) => i.decode()));
  });
  await page.mouse.move(0, 0);
  await page.screenshot({ path: path.join('tmp', 'workspace-ui', name + '.png'), animations: 'disabled' });
}

async function workspace(t, viewport) {
  const file = path.resolve('tmp/tests', randomUUID(), 'resume.paper.json');
  const server = start({ file, port: 0, quiet: true });
  await once(server, 'listening');
  let browser;
  t.after(async () => {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  });
  browser = await launchBrowser();
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  const url = 'http://127.0.0.1:' + server.address().port;
  return { file, page, url };
}

async function openMarkdown(page) {
  await page.waitForSelector('#visual-editor');
  assert.equal(await page.isVisible('#editor'), false);
  await page.click('#source-toggle');
  await page.waitForSelector('#editor');
}

test(
  'direct import keeps input on error, switches sample pages and creates only one document',
  { timeout: 45000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 390, height: 844 });
    await page.goto(url);
    await page.evaluate(() => window.paperReady);
    assert.match(await page.locator('.brand-logo').evaluate((img) => img.currentSrc), /panda\.svg$/);
    assert.ok(
      await page.locator('.desk').evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth > 0;
      })
    );
    await page.click('#import-open');
    const input = page.locator('#resume-file');
    assert.equal(await input.evaluate((e) => e.required), true);
    await page.selectOption('#create-template', 'bilingual');
    await page.click('#sample-switch');
    assert.match(await page.getAttribute('#sample-large', 'href'), /bilingual-en\.png$/);
    assert.ok(await page.isVisible('#bilingual-hint'));
    await page.selectOption('#create-template', 'projects');
    assert.equal(await page.isVisible('#bilingual-hint'), false);
    await page.fill('#resume-name', '张三 · 测试版');
    await input.setInputFiles({ name: 'empty.md', mimeType: 'text/markdown', buffer: Buffer.alloc(0) });
    await page.click('#create-submit');
    assert.ok(await page.isVisible('#create-dialog [role=alert]'));
    assert.equal(library.list(file).length, 0);
    await page.click('#clear-file');
    assert.equal(await page.inputValue('#resume-name'), '张三 · 测试版');
    assert.equal(await input.inputValue(), '');
    await input.setInputFiles('templates/examples/projects.md');
    await page.click('#create-submit');
    await openMarkdown(page);
    await page.waitForFunction(() => window.PaperApp.getRevision());
    const docs = library.list(file);
    assert.equal(docs.length, 1);
    assert.equal(docs[0].name, '张三 · 测试版');
    assert.match(await page.inputValue('#editor'), /城市数据观察/);
    await page.click('#show-preview');
    await page.waitForSelector('#pdf-pages canvas');
    await page.click('#page-fit');
    await page.waitForFunction(() => {
      const pages = document.getElementById('pdf-pages');
      return pages.scrollWidth > pages.clientWidth && pages.querySelector('canvas').clientWidth === 794;
    });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.click('#show-write');
    assert.match(await page.inputValue('#editor'), /城市数据观察/);
    await page.click('#home-button');
    await page.waitForSelector('.recent-item');
    await page.click('.recent-item');
    await page.waitForURL(url + '/?resume=' + docs[0].id);
    assert.equal(library.list(file).length, 1);
  }
);

test(
  'resizing, shortcuts and preview retries preserve the shared document',
  { timeout: 45000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 1440, height: 900 });
    store.commit(
      file,
      { markdown: '# 张三\n\n## 工作经历\n测试内容', settings: { templateId: 'projects' } },
      null
    );
    await page.route(
      '**/api/preview?*',
      (route) => route.fulfill({ status: 500, json: { error: { message: 'test failure' } } }),
      { times: 1 }
    );
    await page.goto(url);
    await page.waitForSelector('#preview-retry');
    await page.click('#preview-retry');
    const canvas = page.locator('#pdf-pages canvas').first();
    await canvas.waitFor();
    assert.equal(await page.locator('.preview-actions').isVisible(), false);
    assert.equal(await page.locator('#page-fit').innerText(), '');
    assert.equal(await page.getAttribute('#page-fit', 'aria-label'), '整页查看');
    const before = await canvas.evaluate((c) => c.width);
    await page.click('#page-fit');
    await page.waitForFunction((w) => document.querySelector('#pdf-pages canvas').width < w, before);
    assert.equal(await page.getAttribute('#page-fit', 'aria-label'), '适应宽度');
    await page.click('#page-fit');
    await page.waitForFunction((w) => document.querySelector('#pdf-pages canvas').width === w, before);
    const split = page.locator('#divider');
    const box = await split.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(720, box.y + 100, { steps: 6 });
    await page.mouse.up();
    assert.equal(await split.getAttribute('aria-valuenow'), '50');
    await split.press('ArrowRight');
    assert.equal(await split.getAttribute('aria-valuenow'), '52');
    await page.reload();
    await page.evaluate(() => window.paperReady);
    assert.equal(await split.getAttribute('aria-valuenow'), '52');
    await split.dblclick();
    assert.equal(await split.getAttribute('aria-valuenow'), '42');
    await page.click('#layout-toggle');
    await page.selectOption('#template-select', 'bilingual');
    await page.waitForSelector('#translation-dialog');
    await page.keyboard.press('Escape');
    assert.equal(await page.inputValue('#template-select'), 'projects');
    await page.click('#layout-close');
    await page.click('#image-open');
    await page.setInputFiles('#image-file', 'templates/portrait.png');
    await page.click('#image-close');
    await page.click('#image-open');
    assert.equal(await page.inputValue('#image-file'), '');
    await page.click('#image-close');
    await openMarkdown(page);
    const editor = page.locator('#editor');
    await editor.evaluate((e) => {
      e.focus();
      e.setSelectionRange(e.value.length - 4, e.value.length);
    });
    await editor.press('Control+b');
    await page.waitForFunction(() => document.getElementById('save-status').textContent === '');
    assert.match(store.load(file).markdown, /\*\*测试内容\*\*/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('#show-preview');
    await page.click('#show-write');
    assert.equal(await editor.inputValue(), store.load(file).markdown);
  }
);

async function savedDocument(page, file) {
  await page.waitForURL('**/?resume=*');
  await page.waitForFunction(
    () => window.PaperApp.getRevision() && !document.getElementById('save-status').textContent
  );
  const id = new URL(page.url()).searchParams.get('resume');
  assert.match(id, /^[a-f0-9-]{36}$/);
  const doc = store.load(library.resolve(file, id));
  assert.equal(doc.markdown, await page.inputValue('#editor'));
  return id;
}

test(
  'template editing uses the regular editor, saves on the first edit and reopens on mobile',
  { timeout: 45000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 1280, height: 720 });
    const previous = store.commit(file, { markdown: '# 原始文档\n原文' }, null).document;
    await page.addInitScript(() => localStorage.setItem('paper-resume-last-edited', 'primary'));
    const writes = [];
    page.on('request', (r) => {
      if (r.method() === 'PUT' && new URL(r.url()).pathname === '/api/document')
        writes.push(new URL(r.url()).searchParams);
    });
    await page.goto(url + '/?view=home');
    await page.evaluate(() => window.paperReady);
    await capture(page, 'home');
    assert.equal(await page.isVisible('.back'), false);
    assert.match(await page.textContent('#tour-open'), /从头写/);
    const exampleCard = page.locator('.template-card[data-template=projects]');
    await exampleCard.click();
    await page.waitForSelector('#visual-editor');
    const back = page.getByRole('button', { name: '返回首页' });
    const checkNavigation = async () => {
      assert.equal(await page.textContent('#brand-name'), '纸页简历');
      assert.ok(await back.locator('.back').isVisible());
      const box = await back.boundingBox();
      const download = await page.locator('#pdf-download').boundingBox();
      assert.ok(box.x <= 24 && box.x + box.width < download.x);
      assert.ok(download.x + download.width <= page.viewportSize().width);
    };
    await checkNavigation();
    assert.equal(
      await page
        .locator('.editor-footer,.locate-hint,#preview-title,#word-count,[id^="try-"],body.trying')
        .count(),
      0
    );
    assert.equal(await page.locator('#source-toggle').innerText(), '');
    assert.equal(await page.getAttribute('#source-toggle', 'aria-label'), '切换到 Markdown');
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.equal(await page.isVisible('#editor'), false);
    await page.waitForSelector('#pdf-pages canvas');
    assert.ok(await page.isVisible('#page-fit'));
    assert.equal(await page.textContent('#document-name'), '张三');
    assert.equal(await page.evaluate(() => window.getSelection().toString()), '张三');
    assert.equal(library.list(file).length, 1);
    assert.equal(await page.evaluate(() => localStorage.getItem('paper-resume-last-edited')), 'primary');
    assert.deepEqual(writes, []);
    const original = await page.inputValue('#editor');
    await page.keyboard.insertText('李四');
    const changed = original.replace('# 张三', '# 李四');
    assert.equal(await page.inputValue('#editor'), changed);
    const id = await savedDocument(page, file);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].get('from'), 'projects');
    assert.equal(writes[0].get('id'), id);
    assert.equal(await page.textContent('#document-name'), '李四');
    assert.equal(await page.evaluate(() => localStorage.getItem('paper-resume-last-edited')), id);
    await back.locator('.back').click();
    await page.waitForSelector('#home-view');
    assert.doesNotMatch(await exampleCard.innerText(), /继续编辑/);
    assert.equal(store.load(file).revision, previous.revision);
    assert.equal(library.list(file).length, 2);
    await page.setViewportSize({ width: 390, height: 844 });
    const recent = page.locator('.recent-item[data-id="' + id + '"]');
    await recent.click();
    await page.waitForURL(url + '/?resume=' + id);
    await page.waitForFunction(() => window.PaperApp.getRevision());
    await checkNavigation();
    assert.equal(await page.inputValue('#editor'), changed);
    assert.equal(await page.isVisible('#pdf-pages'), false);
    await capture(page, 'mobile');
    await page.click('#show-preview');
    await page.waitForSelector('#pdf-pages canvas');
    await page.click('#show-write');
    await page.setViewportSize({ width: 320, height: 680 });
    await checkNavigation();
    await back.press('Enter');
    await page.waitForSelector('#home-view');
    await exampleCard.click();
    await page.waitForSelector('#visual-editor');
    assert.equal(await page.inputValue('#editor'), original);
    await page.click('#home-button');
    await page.waitForSelector('#home-view');
    assert.equal(library.list(file).length, 2);
    assert.equal(writes.length, 1);
  }
);

test(
  'after the first PUT fails the same new document recovers, including edits typed while saving',
  { timeout: 45000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 1280, height: 720 });
    const attempts = [];
    const retry = Promise.withResolvers(),
      release = Promise.withResolvers();
    await page.route('**/api/document?*', async (route) => {
      const req = route.request();
      if (req.method() !== 'PUT') return route.continue();
      const params = new URL(req.url()).searchParams;
      attempts.push(params.get('id'));
      if (attempts.length === 1)
        return route.fulfill({ status: 503, json: { error: { message: '示例保存失败' } } });
      if (attempts.length === 2) {
        retry.resolve();
        await release.promise;
      }
      return route.continue();
    });
    await page.goto(url + '/?view=try');
    await page.evaluate(() => window.paperReady);
    await openMarkdown(page);
    const first = '# 李四\n\n## 工作经历\n初稿';
    try {
      await page.fill('#editor', first);
      await page.waitForSelector('#notice');
      assert.ok((await page.textContent('#save-status')).trim());
      assert.equal(await page.inputValue('#editor'), first);
      assert.equal(library.list(file).length, 0);
      await page.fill('#editor', first + '\n第一次补充');
      await retry.promise;
      await page.fill('#editor', first + '\n第一次补充\n保存期间的第二次补充');
    } finally {
      release.resolve();
    }
    const id = await savedDocument(page, file);
    assert.ok(attempts.length >= 3);
    assert.deepEqual([...new Set(attempts)], [id]);
    assert.equal(library.list(file).length, 1);
    assert.equal(
      store.load(library.resolve(file, id)).markdown,
      first + '\n第一次补充\n保存期间的第二次补充'
    );
    await page.reload();
    await page.evaluate(() => window.paperReady);
    assert.equal(await page.inputValue('#editor'), first + '\n第一次补充\n保存期间的第二次补充');
  }
);

test(
  'an invalid first edit survives a draft reload, then saves under the same ID once corrected',
  { timeout: 45000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 1280, height: 720 });
    const original = store.commit(file, { markdown: '# 原始简历\n保留原文' }, null).document;
    await page.goto(url + '/?view=home');
    await page.click('.template-card[data-template=projects]');
    await openMarkdown(page);
    const incomplete = '::: center\n# 李四\n产品经理 · 编辑中的个人简介';
    const failed = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' && new URL(response.url()).pathname === '/api/document'
    );
    await page.fill('#editor', incomplete);
    const response = await failed;
    assert.equal(response.status(), 400);
    const id = new URL(response.url()).searchParams.get('id');
    await page.waitForSelector('#notice');
    assert.ok((await page.textContent('#save-status')).trim());
    assert.equal(new URL(page.url()).searchParams.get('draft'), id);
    assert.equal(library.list(file).length, 1);
    await page.reload();
    await page.evaluate(() => window.paperReady);
    assert.equal(new URL(page.url()).searchParams.get('draft'), id);
    assert.equal(await page.inputValue('#editor'), incomplete);
    assert.equal(library.list(file).length, 1);
    await openMarkdown(page);
    const corrected = incomplete + '\n:::\n\n## 工作经历\n完成项目';
    await page.fill('#editor', corrected);
    assert.equal(await savedDocument(page, file), id);
    assert.equal(store.load(library.resolve(file, id)).markdown, corrected);
    assert.equal(store.load(file).revision, original.revision);
    assert.equal(library.list(file).length, 2);
    await page.reload();
    await page.evaluate(() => window.paperReady);
    assert.equal(await page.inputValue('#editor'), corrected);
  }
);

test(
  'format shelf preserves selection, supports keyboard and undo, and autosaves only the active document',
  { timeout: 45000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 1440, height: 900 });
    const original = '# 张三\n\n工作经历\n\n产品经理\n2025.01 - 至今';
    store.commit(file, { markdown: original }, null);
    await page.goto(url);
    await page.evaluate(() => window.paperReady);
    await openMarkdown(page);
    const editor = page.locator('#editor');
    const select = (start, end) =>
      editor.evaluate(
        (e, [s, n]) => {
          e.focus();
          e.setSelectionRange(s, n);
        },
        [start, end]
      );
    const saved = () => page.waitForFunction(() => document.getElementById('save-status').textContent === '');
    await select(6, 10);
    await page.click('#syntax-open');
    assert.ok(await page.isVisible('#format-shelf'));
    await page.keyboard.press('Escape');
    assert.ok(!(await page.isVisible('#format-shelf')));
    await page.click('#syntax-open');
    await page.click('[data-insert=section]');
    await saved();
    assert.equal(store.load(file).markdown, original.replace('工作经历', '## 工作经历'));
    await page.click('#undo-format');
    await saved();
    assert.equal(store.load(file).markdown, original);
    await select(original.indexOf('产品经理'), original.length);
    await page.click('#syntax-open');
    await page.click('[data-insert=columns]');
    await saved();
    assert.match(store.load(file).markdown, /::: row\n产品经理 \|\| 2025\.01 - 至今\n:::/);
    await editor.press('Control+z');
    await saved();
    assert.equal(store.load(file).markdown, original);
    await select(original.length, original.length);
    await page.click('#syntax-open');
    await page.click('[data-insert=entry]');
    assert.equal(await editor.evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd)), '公司名称');
    await page.keyboard.insertText('示例公司');
    await saved();
    assert.match(store.load(file).markdown, /### 示例公司 \| 2024\.01 - 至今/);
    assert.ok(!(await page.isVisible('#undo-format')));
    await page.click('#syntax-open');
    const current = store.load(file);
    store.commit(file, { markdown: '# 另一端修改' }, current.revision);
    await page.waitForFunction(() => document.getElementById('editor').value === '# 另一端修改');
    assert.equal(await page.isVisible('#format-shelf'), false);
    assert.equal(await page.isVisible('#undo-format'), false);
  }
);

test(
  'viewing, exporting and canceling do not add records, while returning after an edit flushes it',
  { timeout: 60000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 1280, height: 720 });
    const started = [];
    page.on('request', (r) => {
      const params = new URL(r.url()).searchParams;
      if (r.method() === 'PUT' && params.has('from')) started.push(params.get('from'));
    });
    await page.goto(url);
    const academic = page.locator('.template-card[data-template=academic]');
    const original = require('../lib/templates').example('academic');
    await academic.click();
    await page.waitForSelector('#visual-editor');
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.equal(await page.inputValue('#editor'), original.markdown);
    assert.equal(await page.textContent('#document-name'), 'Jack');
    await page.waitForSelector('#pdf-pages canvas');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#pdf-download')]);
    assert.equal(download.suggestedFilename(), 'Jack.pdf');
    assert.equal(await download.failure(), null);
    await page.click('#home-button');
    await page.waitForSelector('#home-view');
    await page.click('#import-open');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#create-dialog', { state: 'hidden' });
    assert.equal(library.list(file).length, 0);
    assert.deepEqual(started, []);
    await academic.click();
    await openMarkdown(page);
    const edited = original.markdown.replace('# Jack', '# Alex');
    await page.fill('#editor', edited);
    await page.click('#home-button');
    await page.waitForSelector('#home-view');
    const [doc] = library.list(file);
    assert.equal(store.load(doc.file).markdown, edited);
    assert.equal(doc.name, 'Alex');
    await page.click('#tour-open');
    await page.waitForSelector('#visual-editor');
    await page.waitForSelector('#pdf-pages canvas');
    await capture(page, 'blank');
    const draft = await page.inputValue('#editor');
    assert.equal(await page.textContent('#document-name'), '新简历');
    assert.match(draft, /^## 教育经历/m);
    assert.doesNotMatch(draft, /Human-Centered AI Laboratory|Microsoft|Apple|城市数据观察|示例公司/);
    assert.ok(draft.length < original.markdown.length / 2);
    assert.equal(library.list(file).length, 1);
    await page.click('#home-button');
    await page.waitForSelector('#home-view');
    assert.equal(library.list(file).length, 1);
    await page.click('#tour-open');
    await openMarkdown(page);
    await page.fill('#editor', draft + '\n新增内容');
    const id = await savedDocument(page, file);
    assert.notEqual(id, doc.id);
    assert.deepEqual(started, ['academic', 'blank']);
    assert.equal(store.load(doc.file).markdown, edited);
    assert.equal(library.list(file).length, 2);
  }
);

test(
  'each inline format renders in the document model and can be undone without duplicating the resume',
  { timeout: 45000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 390, height: 844 });
    await page.goto(url + '/?view=try');
    await page.evaluate(() => window.paperReady);
    await openMarkdown(page);
    const cases = {
      name: 'h1',
      section: 'h2',
      entry: 'h3 .entry-date',
      bullet: 'li',
      center: '.layout-center',
      columns: '[data-columns="2"]',
      three: '[data-columns="3"]',
      page: '.page-break',
    };
    for (const [kind, selector] of Object.entries(cases)) {
      await page.fill('#editor', '原文\n');
      await page.click('#syntax-open');
      await page.click('[data-insert=' + kind + ']');
      assert.equal(await page.locator('#resume ' + selector).count(), 1, kind);
      await page.click('#undo-format');
      assert.equal(await page.inputValue('#editor'), '原文\n', kind);
    }
    await page.fill('#editor', '::: center\n# 张三\n:::');
    await page.locator('#editor').evaluate((e) => e.setSelectionRange(15, 15));
    await page.click('#syntax-open');
    await page.click('[data-insert=three]');
    assert.match(await page.inputValue('#editor'), /# 张三\n:::\n::: row/);
    await savedDocument(page, file);
    assert.equal(library.list(file).length, 1);
    await page.click('#show-preview');
    await page.waitForSelector('#pdf-pages canvas');
  }
);

test(
  'UI theme follows the system initially, remembers a manual choice and leaves paper unchanged',
  { timeout: 45000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 390, height: 844 });
    const mode = () => page.getAttribute('html', 'data-ui-theme');
    const styles = (selector, prop) =>
      page
        .locator(selector)
        .first()
        .evaluate((node, key) => getComputedStyle(node)[key], prop);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(url + '/?view=home');
    await page.evaluate(() => window.paperReady);
    assert.equal(await mode(), 'dark');
    await capture(page, 'dark-mobile-home');
    const darkHome = await styles('body', 'backgroundColor');
    assert.ok(await page.isVisible('#theme-toggle .sun'));
    assert.deepEqual(
      await page
        .locator('.template-image')
        .evaluateAll((nodes) => nodes.map((n) => getComputedStyle(n).backgroundImage)),
      Array(4).fill('none')
    );
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(() => document.documentElement.dataset.uiTheme === 'light');
    assert.notEqual(await styles('body', 'backgroundColor'), darkHome);
    await page.click('#theme-toggle');
    assert.equal(await mode(), 'dark');
    await page.reload();
    await page.evaluate(() => window.paperReady);
    assert.equal(await mode(), 'dark');
    await page.click('.template-card[data-template=projects]');
    await page.waitForSelector('#visual-editor');
    await capture(page, 'dark-mobile-sample');
    const example = await page.inputValue('#editor');
    await page.click('#show-preview');
    await page.waitForSelector('#pdf-pages canvas');
    assert.equal(await styles('.pdf-page', 'backgroundColor'), 'rgb(255, 255, 255)');
    await page.click('#theme-toggle');
    await capture(page, 'mobile-sample');
    assert.equal(await page.inputValue('#editor'), example);
    assert.equal(await styles('.pdf-page', 'backgroundColor'), 'rgb(255, 255, 255)');
    await page.click('#theme-toggle');
    assert.equal(await styles('.pdf-page', 'backgroundColor'), 'rgb(255, 255, 255)');
    assert.equal(library.list(file).length, 0);

    const original = store.commit(
      file,
      { markdown: '# 张三\n## 工作经历\n产品经理', settings: { theme: 'navy' } },
      null
    ).document;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(url + '/?resume=primary');
    const canvas = page.locator('#pdf-pages canvas').first();
    await canvas.waitFor();
    assert.equal(await mode(), 'dark');
    const pdfUrl = url + '/api/pdf?revision=' + original.revision;
    const download = async () => {
      const result = await page.request.get(pdfUrl);
      assert.ok(result.ok());
      return result.body();
    };
    const before = await download();
    const pixels = await canvas.evaluate((c) => c.toDataURL());
    await openMarkdown(page);
    const darkEditor = await styles('#editor', 'backgroundColor');
    assert.equal(await styles('.pdf-page', 'backgroundColor'), 'rgb(255, 255, 255)');
    assert.equal(await styles('#resume', 'colorScheme'), 'light');
    await page.click('#theme-toggle');
    assert.notEqual(await styles('#editor', 'backgroundColor'), darkEditor);
    assert.equal(await canvas.evaluate((c) => c.toDataURL()), pixels);
    assert.ok(before.equals(await download()));
    assert.equal(store.load(file).revision, original.revision);
    assert.equal(await page.getAttribute('#resume', 'data-theme'), 'navy');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    assert.equal(await mode(), 'light');
  }
);

// Read the actual PDF text positions instead of hard-coding Chrome coordinates.
async function clickProjectHeading(page) {
  const id = new URL(page.url()).searchParams.get('resume');
  const response = await page.request.get(new URL('/api/pdf?id=' + id, page.url()).href);
  assert.ok(response.ok());
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await response.body()), useSystemFonts: true })
    .promise;
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      const sheet = await pdf.getPage(number);
      const viewport = sheet.getViewport({ scale: 1 });
      const items = (await sheet.getTextContent()).items.filter((item) => item.str?.trim() && item.width > 0);
      const first = items.find((item, index) => {
        if (!item.str.trim().startsWith('个')) return false;
        return items
          .slice(index, index + 4)
          .map((n) => n.str)
          .join('')
          .normalize('NFKC')
          .replace(/\s/g, '')
          .startsWith('个人项目');
      });
      if (!first) continue;
      const canvas = page.locator('#pdf-pages canvas').nth(number - 1);
      const size = await canvas.boundingBox();
      await canvas.click({
        position: {
          x: ((first.transform[4] + first.width / 2) * size.width) / viewport.width,
          y: ((viewport.height - first.transform[5] - first.height * 0.35) * size.height) / viewport.height,
        },
      });
      return;
    }
    assert.fail('个人项目 was not found in the saved PDF');
  } finally {
    await pdf.loadingTask.destroy();
  }
}

test(
  'visual typing keeps markup, selection, undo and PDF navigation intact',
  { timeout: 45000 },
  async (t) => {
    const { page, url, file } = await workspace(t, { width: 1440, height: 900 });
    await page.goto(url + '/?view=try');
    await page.evaluate(() => window.paperReady);
    const value = () => page.inputValue('#editor');
    const input = await value();
    const visible = await page.locator('#visual-editor').innerText();
    assert.doesNotMatch(visible, /::: center|\*\*|### |\{size=|https:\/\/example/);
    assert.ok(visible.includes('工作经历'));
    await page.waitForSelector('#pdf-pages canvas');
    await capture(page, 'example');
    await page.click('#syntax-open');
    assert.equal(await page.isVisible('#format-help'), false);
    const menu = await page.locator('#format-shelf').boundingBox();
    const selection = await page.evaluate(() => {
      const r = window.getSelection().getRangeAt(0).getBoundingClientRect();
      return { left: r.left, bottom: r.bottom };
    });
    assert.ok(menu.y < 250 && (menu.y >= selection.bottom || menu.x + menu.width <= selection.left));
    await page.keyboard.press('Escape');
    await page.keyboard.insertText('林一');
    assert.equal(await value(), input.replace('# 张三', '# 林一'));
    const active = page.locator('.edit-field').filter({ hasText: '针对“代码能运行' });
    await active.evaluate((field) => {
      const r = document.createRange();
      r.selectNodeContents(field.firstChild);
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(r);
    });
    await page.keyboard.insertText('故障复现');
    assert.equal(await value(), input.replace('# 张三', '# 林一').replace('故障定位', '故障复现'));
    const edited = await value();
    await page.click('#source-toggle');
    await page.click('#source-toggle');
    assert.equal(await value(), edited);
    await page.keyboard.press('Control+z');
    assert.equal(await value(), input.replace('# 张三', '# 林一'));
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await value(), edited);
    await savedDocument(page, file);
    await latestPreview(page);
    assert.equal(await value(), edited);
    await clickProjectHeading(page);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), '个人项目');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('新建项目');
    assert.ok((await value()).includes('## 个人项目\n新建项目'));
    await savedDocument(page, file);
    assert.equal(library.list(file).length, 1);
  }
);
test(
  'template previews can be canceled without a write, and never overwrite a subsequent CLI change',
  { timeout: 60000 },
  async (t) => {
    const { page, url, file } = await workspace(t, { width: 1440, height: 900 });
    const original = store.commit(
      file,
      {
        markdown: '# 张三\n\n## 工作经历\n完成项目\n\n## 教育经历\n示例大学',
        settings: { templateId: 'projects' },
      },
      null
    ).document;
    await page.goto(url + '/?resume=primary');
    await page.evaluate(() => window.paperReady);
    await page.click('#layout-toggle');
    await page.selectOption('#template-select', 'internship');
    await page.waitForSelector('#template-pages canvas');
    await capture(page, 'preview');
    assert.equal(store.load(file).revision, original.revision);
    assert.equal(await page.inputValue('#editor'), original.markdown);
    await page.click('#template-cancel');
    assert.equal(await page.inputValue('#template-select'), 'projects');
    assert.ok(await page.isVisible('#pdf-pages'));
    assert.equal(store.load(file).revision, original.revision);
    await page.selectOption('#template-select', 'internship');
    await page.waitForSelector('#template-pages canvas');
    const external = store.commit(
      file,
      { ...original, markdown: original.markdown + '\n另一端修改' },
      original.revision
    ).document;
    await page.click('#template-apply');
    await page.waitForSelector('#template-review', { state: 'hidden' });
    assert.equal(store.load(file).revision, external.revision);
    await page.waitForFunction(() => document.getElementById('editor').value.includes('另一端修改'));
  }
);

test(
  'visual content survives a composition, multi-line paste, bold and save to PDF',
  { timeout: 45000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(url + '/?view=home');
    await page.evaluate(() => window.paperReady);
    await capture(page, 'dark-home');
    await page.click('.template-card[data-template=projects]');
    await page.waitForSelector('#pdf-pages canvas');
    await capture(page, 'dark-editor');
    await page.click('#theme-toggle');
    const field = page.locator('#visual-editor [aria-label="姓名"]');
    await field.evaluate((e) => {
      e.focus();
      e.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      e.textContent = '李四';
      e.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: '李四' }));
    });
    assert.equal(await page.textContent('#resume h1'), '张三');
    await field.evaluate((e) =>
      e.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '李四' }))
    );
    assert.equal(await page.textContent('#resume h1'), '李四');
    const paragraph = page.locator('.edit-field').filter({ hasText: '对照预期输出' });
    await paragraph.evaluate((e) => {
      e.focus();
      const range = document.createRange();
      range.selectNodeContents(e);
      range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    await page.keyboard.press('Enter');
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', '用户反馈\n补充说明');
      document.activeElement.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data })
      );
    });
    assert.match(await page.inputValue('#editor'), /用户反馈\n补充说明/);
    await page
      .locator('.edit-field')
      .getByText('用户反馈', { exact: true })
      .evaluate((e) => {
        const r = document.createRange();
        r.selectNodeContents(e);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
      });
    await page.click('[data-format=bold]');
    assert.match(await page.inputValue('#editor'), /\*\*用户反馈\*\*/);
    await page.click('#undo-format');
    await savedDocument(page, file);
    await latestPreview(page);
    await page.click('#syntax-open');
    await capture(page, 'format');
    await page.keyboard.press('Escape');
    const edited = await page.inputValue('#editor');
    const [saved] = library.list(file);
    assert.equal(store.load(saved.file).markdown, edited);
    assert.equal(await page.locator('#visual-editor [aria-label="姓名"]').innerText(), '李四');
    await capture(page, 'editor');
    await page.click('#layout-toggle');
    await capture(page, 'style');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#pdf-download')]);
    const read = await require('../lib/import').pdfText(
      require('node:fs').readFileSync(await download.path())
    );
    for (const token of ['李四', '补充说明', '信息管理与信息系统'])
      assert.ok(read.text.includes(token), token);
  }
);

test(
  'inline rename cancels cleanly, and blur or style edits save one independent copy',
  { timeout: 45000 },
  async (t) => {
    const { file, page, url } = await workspace(t, { width: 390, height: 844 });
    await page.goto(url + '/?view=home');
    await page.click('#tour-open');
    await page.click('#document-name');
    await page.fill('#rename-name', '取消的名字');
    await page.press('#rename-name', 'Escape');
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.equal(await page.textContent('#document-name'), '新简历');
    assert.equal(library.list(file).length, 0);
    await page.click('#document-name');
    await page.fill('#rename-name', '求职版');
    await page.click('#home-button');
    await page.waitForSelector('.recent-item');
    const [first] = library.list(file);
    assert.equal(first.name, '求职版');
    assert.equal(store.load(first.file).markdown, require('../lib/templates').example('blank').markdown);
    await page.click('.template-card[data-template=projects]');
    await page.click('#layout-toggle');
    assert.equal(library.list(file).length, 1);
    await page.selectOption('[data-setting=fontFamily]', 'yahei');
    const id = await savedDocument(page, file);
    assert.equal(library.list(file).length, 2);
    const styled = store.load(library.resolve(file, id));
    assert.equal(styled.settings.fontFamily, 'yahei');
    assert.equal(styled.markdown, require('../lib/templates').example('projects').markdown);
    assert.notEqual(first.id, id);
  }
);
