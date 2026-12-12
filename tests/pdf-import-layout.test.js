'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { PDFDocument, StandardFonts, PDFName, PDFString } = require('pdf-lib');
const importer = require('../lib/import');
const { arrange } = require('../lib/ingest');
const { normalizeGlyphs } = require('../lib/import-links');
const templates = require('../lib/templates');

test('positioned text keeps CJK glyphs when the standard CID font has no embedded Unicode table', async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const ctx = pdf.context;
  const child = ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'CIDFontType0',
      BaseFont: 'STSong-Light',
      CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('GB1'), Supplement: 4 },
    })
  );
  const face = ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'Type0',
      BaseFont: 'STSong-Light',
      Encoding: 'UniGB-UCS2-H',
      DescendantFonts: [child],
    })
  );
  page.node.setFontDictionary(PDFName.of('Body'), face);
  const hex = Buffer.from('教育经历', 'utf16le').swap16().toString('hex');
  page.node.addContentStream(ctx.register(ctx.flateStream('BT /Body 10 Tf 40 700 Td <' + hex + '> Tj ET')));
  const raw = await importer.pdfText(Buffer.from(await pdf.save()));
  assert.equal(raw.text.trim(), '教育经历');
  assert.deepEqual(raw.ocrPages, []);
  assert.equal(normalizeGlyphs('⻛⻨⼾ ①'), '风麦户 ①');
  assert.equal(normalizeGlyphs('⺓⻁⻈⻑⻣⺠⻆⻘'), '幺虎讠長骨民角青');
});

test('visible vector dots restore distinct items; a lone icon and wide line are not bullets', async () => {
  const pdf = await PDFDocument.create(),
    page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const put = (text, x, y, size = 9) => page.drawText(text, { x, y, size, font });
  put('Sample Name', 30, 796, 16);
  put('Experience', 30, 760, 12);
  put('Example Studio 2020.03 - Present', 30, 735);
  page.drawCircle({ x: 20, y: 738, size: 1.4 });
  page.drawRectangle({ x: 20, y: 755, width: 540, height: 1 });
  put('Built the product for', 40, 709);
  put('12 customers', 40, 697);
  put('Delivered 3 releases', 40, 681);
  for (const y of [709, 681]) page.drawCircle({ x: 31, y: y + 3, size: 1.5 });
  const bytes = Buffer.from(await pdf.save());
  const raw = await importer.pdfText(bytes);
  assert.deepEqual([...raw.bulletLines], [4, 6]);
  assert.equal(raw.sourceFontSizePt, 9);
  const p = await importer.prepare(bytes, 'fixture.pdf', 'projects');
  assert.match(p.document.markdown, /- Built the product for 12 customers\n- Delivered 3 releases/);
  assert.ok(importer.contentAudit(p.text, p.structure).preserved);
});

test('PDF ordinals, long identifiers and decimal values survive conversion with the original indices', () => {
  const source =
    '张三\n教 育 经 历\n示例学校 2020.02 - 2024.03\n3.项目数量 3.5\n8. 指标 90%\n2021. 阶段目标 24';
  const md = importer.toMarkdown(source, { format: 'pdf' });
  assert.match(md, /## 教育经历/);
  const endYear = importer.toMarkdown('张三\n工作经历\n2021.', {format:'pdf'});
  assert.ok(endYear.includes('2021\\.'));
  assert.match(md, /3\.项目数量 3\.5/);
  assert.match(md, /8\\\. 指标 90%/);
  assert.match(md, /2021\\\. 阶段目标 24/);
  const result = templates.apply({ markdown: md }, 'projects');
  assert.ok(importer.contentAudit(source, require('../resume-structure').parse(result.markdown)).preserved);
  assert.equal(
    importer.contentAudit(source, require('../resume-structure').parse(result.markdown.replace('90%', '91%')))
      .preserved,
    false
  );
});

test(
  'a real single-page PDF can recover a readable one-page layout while keeping all entries',
  { timeout: 60000 },
  async () => {
    const pdf = await PDFDocument.create(),
      page = pdf.addPage([595, 842]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    [
      'Sample Name',
      'Experience',
      'Sample Studio 2022.03 - Present',
      ...Array.from(
        { length: 53 },
        (_, i) => '- Recorded ' + (i + 1) + ' results and verified the daily totals.'
      ),
    ].forEach((line, i) => page.drawText(line, { x: 40, y: 802 - i * 13, font, size: 9 }));
    const p = await importer.prepare(Buffer.from(await pdf.save()), 'one-page.pdf', 'projects');
    const folder = path.resolve('tmp/tests', randomUUID());
    const result = await arrange(p, {
      file: path.join(folder, 'resume.paper.json'),
      output: path.join(folder, 'verify'),
    });
    assert.equal(result.pagination.sourcePages, 1);
    assert.equal(result.report.actualPages, 1);
    assert.deepEqual(result.report.overflow, []);
    assert.ok(Number(result.document.settings.fontSize) >= 9);
    assert.equal(result.document.markdown.match(/Recorded \d+ results/g)?.length, 53);
    assert.ok(importer.contentAudit(p.text, result.structure).preserved);
  }
);

test(
  'Chinese projects with many English product names still get single-page fitting',
  { timeout: 45000 },
  async () => {
    const source = templates.apply(
      {
        markdown:
          '# 张三\n## 工作经历\n### 研发组 | 2024.01 - 至今\n负责整理项目资料，涉及 Linux Python Java SQL Redis Docker Git Chrome。\n' +
          '- 维护项目资料，跟踪每周回访记录。\n'.repeat(52),
      },
      'projects'
    );
    const r = await require('../lib/autolayout').layout(source, { mode: 'editor' });
    assert.equal(r.report.actualPages, 1);
    assert.equal(r.document.markdown.trim(), source.markdown.trim());
    assert.ok(r.attempts.some((a) => a.kind === 'editor-fit'));
  }
);
