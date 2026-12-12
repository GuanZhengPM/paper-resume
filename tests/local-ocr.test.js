'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { recognize } = require('../lib/local-ocr');

test('local OCR ignores empty input, empty selections and unsupported platforms', async () => {
  assert.deepEqual(await recognize(Buffer.alloc(0), [1]), []);
  assert.deepEqual(await recognize(Buffer.from('%PDF'), []), []);
  assert.deepEqual(await recognize(Buffer.from('%PDF'), [0, 1.5, '1', NaN, 51]), []);
  if (process.platform !== 'darwin') assert.deepEqual(await recognize(Buffer.from('%PDF'), [1]), []);
});

const supported =
  process.platform === 'darwin' &&
  spawnSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore' }).status === 0;

test(
  'macOS Vision reads selected image-only pages locally in visual order',
  { skip: !supported, timeout: 170000 },
  async () => {
    const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
    const { PDFDocument, degrees } = require('pdf-lib');
    GlobalFonts.registerFromPath(path.resolve(__dirname, '../fonts/NotoSansSC.ttf'), 'Paper OCR Fixture');
    const pdf = await PDFDocument.create();
    const canvas = createCanvas(1500, 2000),
      ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1500, 2000);
    ctx.fillStyle = '#111';
    ctx.font = '64px "Paper OCR Fixture"';
    ctx.fillText('工作经历', 100, 170);
    ctx.fillText('Product Manager', 100, 380);
    ctx.fillText('2025', 1150, 380);
    ctx.fillText('教育经历', 100, 680);
    ctx.fillText('Project Example', 100, 850);
    const image = await pdf.embedPng(canvas.toBuffer('image/png'));
    pdf.addPage([600, 800]).drawText('Native text layer', { x: 40, y: 700, size: 18 });
    pdf.addPage([600, 800]).drawImage(image, { x: 0, y: 0, width: 600, height: 800 });
    pdf.addPage([600, 800]);
    // Rotate the pixels counterclockwise and compensate via /Rotate. Both
    // versions must read in the same order without guessing orientation.
    const landscape = pdf.addPage([800, 600]);
    landscape.drawImage(image, { x: 800, y: 0, width: 600, height: 800, rotate: degrees(90) });
    landscape.setRotation(degrees(90));
    const data = Buffer.from(await pdf.save());
    const [results, empty] = await Promise.all([recognize(data, [4, 2, 2, 3, 5]), recognize(data, [5])]);
    assert.deepEqual(empty, []);
    assert.deepEqual(
      results.map((row) => row.page),
      [2, 4]
    );
    for (const { text, confidence } of results) {
      assert.ok(confidence > 0 && confidence <= 1);
      assert.match(text.replace(/[ \t]/g, ''), /工作经历\nProductManager2025\n教育经历\nProjectExample/i);
    }
    assert.deepEqual(await recognize(Buffer.from('not a PDF'), [1]), []);
    const mixed = await require('../lib/import').pdfText(data, { ocr: true });
    assert.equal(mixed.pageTexts[0], 'Native text layer');
    assert.deepEqual(mixed.ocrPages, [2, 4]);
    assert.deepEqual(mixed.imagePages, [3]);
    assert.equal(mixed.text.match(/工作经历/g)?.length, 2);
  }
);
