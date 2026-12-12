'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const PaperLocate = require('../preview-locate');
const fake = (locator, items, viewport = { width: 600, height: 800 }) => {
  const canvas = {
    getBoundingClientRect: () => ({
      left: 40,
      top: 30,
      width: viewport.width * 0.6,
      height: viewport.height * 0.6,
    }),
  };
  const events = {};
  let result;
  const surface = {
    querySelector: () => canvas,
    ownerDocument: { createElement: () => ({ style: {} }) },
    append(marker) {
      this.marker = marker;
    },
    addEventListener(name, fn) {
      events[name] = fn;
    },
  };
  locator.install(surface, items, viewport, (start, end) => {
    result = [start, end];
  });
  return (x, y, target = canvas) => {
    result = null;
    const e = { target, clientX: 40 + x * 0.6, clientY: 30 + y * 0.6, button: 0, buttons: 0 };
    events.pointermove?.(e);
    events.click?.(e);
    assert.equal(Boolean(result), Boolean(surface.marker && !surface.marker.hidden));
    return result;
  };
};
const item = (str, x = 20, y = 20, width = 32) => ({
  str,
  transform: [10, 0, 0, 10, x, 800 - y],
  width,
  height: 10,
});
test('coordinates, dates, blank gaps, annotations, offsets', () => {
  const source =
    '![照片](assets/abc)\n::: center\n# 张三\n:::\n### **公司** · 总部 | 2024\n- ⼯作⽤戶\n[邮箱](https://example.com)';
  const f = fake(PaperLocate.create(source), [
    item('张三'),
    item('公司', 20, 46),
    item('总部', 56, 46),
    item('2024', 484, 46),
    item('工作用户', 20, 64),
    item('邮箱', 20, 80),
  ]);
  assert.equal(source.slice(...f(30, 16)), '# 张三');
  assert.equal(source.slice(...f(490, 41)), '### **公司** · 总部 | 2024');
  assert.equal(f(250, 41), null);
  assert.equal(source.slice(...f(32, 60)), '- ⼯作⽤戶');
  assert.equal(f(30, 76, { tagName: 'A' }), null);
  assert.equal(f(30, 16, { tagName: 'IMG' }), null);
  assert.equal(f(30, 26), null);
});
test('ambiguous after missing rows: no jump, unique title anchors the next row', () => {
  const s = '首行\n行内容\n章节名\n行内容';
  const f = fake(PaperLocate.create(s), [item('行内容'), item('章节名', 20, 35), item('行内容', 20, 50)]);
  assert.equal(f(30, 15), null);
  assert.deepEqual(f(30, 46), [s.lastIndexOf('行内容'), s.length]);
});

test('wrapped fragments and duplicates consume distinct source offsets across pages', () => {
  const text = '重复的内容';
  const md = '# 开头\n' + text + '\n## 另一段\n' + text;
  const locator = PaperLocate.create(md);
  const first = fake(locator, [item('开头'), item('重复的', 20, 36), item('内容', 20, 55)]);
  const second = fake(locator, [item('另一段'), item(text, 20, 36)]);
  assert.deepEqual(first(30, 33), [md.indexOf(text), md.indexOf(text) + text.length]);
  assert.deepEqual(first(30, 50), first(30, 33));
  assert.deepEqual(second(30, 32), [md.lastIndexOf(text), md.length]);
});

test('embedded PDF text in every published template maps to the corresponding Markdown line', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const templates = require('../lib/templates');
  for (const k of ['projects', 'bilingual', 'internship', 'academic']) {
    const prefix = path.resolve(__dirname, '..', 'docs', 'templates', k);
    const md = templates.example(k).markdown;
    const locator = PaperLocate.create(md);
    const pdf = await pdfjs.getDocument({
      data: new Uint8Array(fs.readFileSync(prefix + '.pdf')),
      useSystemFonts: true,
    }).promise;
    try {
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i),
          viewport = page.getViewport({ scale: 1 }),
          items = (await page.getTextContent()).items;
        const click = fake(locator, items, viewport);
        const normalize = (s) =>
          s
            .normalize('NFKC')
            .replaceAll('戶', '户')
            .replace(/[^\p{L}\p{N}]/gu, '');
        let checked = 0;
        for (const it of items) {
          if (!it.str || !normalize(it.str) || !it.width || !it.height) continue;
          const range = click(
            it.transform[4] + it.width / 2,
            viewport.height - it.transform[5] - it.height * 0.35
          );
          assert.ok(range, k + ' ' + i + ' ' + it.str);
          const line = md.slice(...range);
          assert.ok(normalize(line).includes(normalize(it.str)), k + ' ' + i + ' ' + it.str + ' -> ' + line);
          checked++;
        }
        assert.ok(checked > 0);
      }
    } finally {
      await pdf.loadingTask.destroy();
    }
  }
});
